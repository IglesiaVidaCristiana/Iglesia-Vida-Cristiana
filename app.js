(() => {
  'use strict';

  const CONFIG = window.APP_CONFIG;
  const appRoot = document.getElementById('app');

  const ROLE_LABELS = {
    admin: 'Administrador',
    ujier: 'Ujier / Grupo de Crecimiento',
    formacion: 'Líder de Formación',
    ministerio: 'Líder de Ministerio',
    pendiente: 'Pendiente de asignación'
  };

  const ESTADOS_MINISTERIO = ['En proceso', 'Completado', 'Pausado', 'Cancelado'];

  // =========================================================================
  // UTILIDADES GENERALES
  // =========================================================================

  function applyBranding() {
    const { nombre, colores } = CONFIG.iglesia;
    document.title = `${nombre} | Seguimiento Interno`;
    const s = document.documentElement.style;
    if (colores?.primario) s.setProperty('--color-primary', colores.primario);
    if (colores?.primarioHover) s.setProperty('--color-primary-hover', colores.primarioHover);
    if (colores?.acento) s.setProperty('--color-accent', colores.acento);
    if (colores?.acentoClaro) s.setProperty('--color-accent-soft', colores.acentoClaro);
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function generateUUID() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function todayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatDateES(isoDate) {
    if (!isoDate) return '—';
    const parts = String(isoDate).slice(0, 10).split('-');
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function cleanPhoneForWhatsApp(phone) {
    const digits = String(phone || '').replace(/[^\d+]/g, '');
    if (!digits) return '';
    if (digits.startsWith('+')) return digits.slice(1);
    if (digits.length <= 10 && CONFIG.iglesia.codigoPaisTelefono) {
      return `${CONFIG.iglesia.codigoPaisTelefono}${digits}`;
    }
    return digits;
  }

  function cleanPhoneForTel(phone) {
    return String(phone || '').replace(/[^\d+]/g, '');
  }

  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  function openModal(title, bodyHtml, onMount) {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-backdrop" id="active-modal-backdrop">
        <div class="modal-box" role="dialog" aria-modal="true">
          <div class="modal-header">
            <h3>${escapeHtml(title)}</h3>
            <button type="button" class="btn btn-secondary btn-sm" id="modal-close-btn">Cerrar</button>
          </div>
          <div id="modal-body">${bodyHtml}</div>
        </div>
      </div>
    `;
    const close = () => { root.innerHTML = ''; };
    document.getElementById('modal-close-btn').addEventListener('click', close);
    document.getElementById('active-modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'active-modal-backdrop') close();
    });
    if (typeof onMount === 'function') onMount(close);
  }

  async function compressImageFile(file, maxDimension = 900, quality = 0.82) {
    if (!file || !file.type.startsWith('image/')) {
      throw new Error('Selecciona una imagen válida.');
    }
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('No se pudo leer la imagen.'));
        image.src = objectUrl;
      });
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        if (width >= height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      return await new Promise((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Error al comprimir la imagen.'))),
          'image/jpeg',
          quality
        );
      });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  // =========================================================================
  // CLIENTE SUPABASE Y URLs FIRMADAS
  // =========================================================================

  if (!CONFIG || !CONFIG.supabaseUrl || CONFIG.supabaseUrl.includes('TU-PROYECTO') || !window.supabase) {
    applyBranding();
    appRoot.innerHTML = `
      <div class="login-wrapper">
        <div class="login-card">
          <h2 style="margin-top:0; color:var(--color-primary);">Falta configurar Supabase</h2>
          <p>Abre el archivo <strong>config.js</strong> y coloca tu <code>supabaseUrl</code> y tu <code>supabaseAnonKey</code>.</p>
        </div>
      </div>
    `;
    return;
  }

  const db = window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });

  const signedUrlCache = new Map();
  function clearSignedUrlCache() { signedUrlCache.clear(); }

  async function getSignedUrl(bucket, path) {
    if (!path) return null;
    const key = `${bucket}:${path}`;
    const cached = signedUrlCache.get(key);
    const now = Date.now();
    if (cached && cached.expiresAt > now + 20000) return cached.url;

    const { data, error } = await db.storage
      .from(bucket)
      .createSignedUrl(path, CONFIG.signedUrlExpiresIn || 300);
    if (error || !data?.signedUrl) return null;

    signedUrlCache.set(key, {
      url: data.signedUrl,
      expiresAt: now + (CONFIG.signedUrlExpiresIn || 300) * 1000
    });
    return data.signedUrl;
  }

  async function ensurePersona({ personaId, nombre, telefono, residencia, autorizacion, fechaAutorizacion, userId }) {
    if (personaId) return personaId;
    const { data, error } = await db
      .from('personas')
      .insert({
        nombre_completo: nombre,
        telefono: telefono || null,
        lugar_residencia: residencia || null,
        autorizacion_datos: Boolean(autorizacion),
        fecha_autorizacion: fechaAutorizacion || todayISO(),
        creado_por: userId
      })
      .select('id')
      .single();
    if (error) throw error;
    return data.id;
  }

  // =========================================================================
  // ESTADO DE SESIÓN Y ENRUTADOR
  // =========================================================================

  let sessionState = null;

  function getAllowedRoutes(rol) {
    const routes = [{ hash: '#/inicio', label: 'Inicio' }];
    if (rol === 'admin' || rol === 'ujier') routes.push({ hash: '#/visitantes', label: 'Visitantes' });
    if (rol === 'admin' || rol === 'formacion') routes.push({ hash: '#/graduados', label: 'Graduados' });
    if (rol === 'admin' || rol === 'ministerio') routes.push({ hash: '#/ministerios', label: 'Ministerios' });
    if (rol === 'admin') {
      routes.push({ hash: '#/recorrido', label: 'Recorrido' });
      routes.push({ hash: '#/admin', label: 'Usuarios' });
    }
    return routes;
  }

  function renderLogin() {
    const { nombre, subtitulo, logoUrl } = CONFIG.iglesia;
    const inicial = (nombre || 'I').charAt(0).toUpperCase();

    appRoot.innerHTML = `
      <div class="login-wrapper">
        <div class="login-card">
          <div class="login-brand">
            ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="Logo" />` : `<div class="brand-badge">${escapeHtml(inicial)}</div>`}
            <h1>${escapeHtml(nombre)}</h1>
            <p>${escapeHtml(subtitulo)}</p>
          </div>
          <form id="login-form">
            <div class="form-group">
              <label for="login-email">Correo electrónico</label>
              <input id="login-email" type="email" class="form-control" required autocomplete="email" placeholder="lider@iglesia.org" />
            </div>
            <div class="form-group">
              <label for="login-password">Contraseña</label>
              <input id="login-password" type="password" class="form-control" required autocomplete="current-password" placeholder="••••••••" />
            </div>
            <button type="submit" class="btn btn-primary btn-block" id="login-btn">Iniciar sesión</button>
          </form>
          <div class="private-notice">
            Herramienta privada exclusiva para líderes autorizados.<br />
            Solicita tu acceso al Administrador.
          </div>
        </div>
      </div>
    `;

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('login-btn');
      btn.disabled = true;
      btn.textContent = 'Ingresando...';
      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;

      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) {
        showToast('Correo o contraseña incorrectos.', 'error');
        btn.disabled = false;
        btn.textContent = 'Iniciar sesión';
        return;
      }
      await bootstrapApp();
    });
  }

  function renderPendingAccess(profile) {
    appRoot.innerHTML = `
      <div class="login-wrapper">
        <div class="login-card" style="text-align:center;">
          <h2 style="color:var(--color-primary);">Cuenta pendiente de activación</h2>
          <p style="color:var(--text-secondary);">
            Tu usuario (<strong>${escapeHtml(profile?.email || '')}</strong>) aún no tiene un rol activo asignado por el Administrador.
          </p>
          <button id="btn-logout-pending" class="btn btn-primary btn-block" style="margin-top:16px;">Cerrar sesión</button>
        </div>
      </div>
    `;
    document.getElementById('btn-logout-pending').addEventListener('click', async () => {
      await db.auth.signOut();
      clearSignedUrlCache();
      renderLogin();
    });
  }

  // =========================================================================
  // VISTA: PANEL DE INICIO
  // =========================================================================

  async function renderDashboardView(container) {
    const rol = sessionState.profile.rol;
    const isAdmin = rol === 'admin';
    const canVis = isAdmin || rol === 'ujier';
    const canGrad = isAdmin || rol === 'formacion';
    const canMin = isAdmin || rol === 'ministerio';

    const now = new Date();
    const inicioMes = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;

    let visMes = 0;
    let visPend = 0;
    let gradsRec = [];
    let procCurso = [];

    if (canVis) {
      const { data } = await db.from('visitantes').select('id, fecha_visita, desea_contacto, seguimientos_visitantes(id)');
      const list = data || [];
      visMes = list.filter((v) => v.fecha_visita >= inicioMes).length;
      visPend = list.filter((v) => v.desea_contacto && (!v.seguimientos_visitantes || v.seguimientos_visitantes.length === 0)).length;
    }
    if (canGrad) {
      const { data } = await db
        .from('graduados')
        .select('id, nombre_completo, fecha_graduacion, programas(nombre)')
        .order('fecha_graduacion', { ascending: false })
        .limit(5);
      gradsRec = data || [];
    }
    if (canMin) {
      const { data } = await db
        .from('ministerio_procesos')
        .select('id, nombre_completo, fecha_inicio, estado, ministerios(nombre)')
        .eq('estado', 'En proceso')
        .order('fecha_inicio', { ascending: false })
        .limit(8);
      procCurso = data || [];
    }

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>Panel de Inicio</h2>
          <p>Bienvenido/a, <strong>${escapeHtml(sessionState.profile.nombre_completo)}</strong> (${escapeHtml(ROLE_LABELS[rol] || rol)})</p>
        </div>
      </div>

      <div class="stats-grid">
        ${canVis ? `
          <div class="stat-card"><div class="stat-label">Visitantes del mes</div><div class="stat-value">${visMes}</div></div>
          <div class="stat-card"><div class="stat-label">Pendientes de contacto</div><div class="stat-value">${visPend}</div></div>
        ` : ''}
        ${canGrad ? `
          <div class="stat-card"><div class="stat-label">Graduados recientes</div><div class="stat-value">${gradsRec.length}</div></div>
        ` : ''}
        ${canMin ? `
          <div class="stat-card"><div class="stat-label">Procesos en ministerio en curso</div><div class="stat-value">${procCurso.length}</div></div>
        ` : ''}
      </div>

      ${canGrad ? `
        <div class="card">
          <div class="card-title">
            <span>Graduados recientes</span>
            <a href="#/graduados" class="btn btn-secondary btn-sm">Ir a Graduados</a>
          </div>
          ${gradsRec.length === 0 ? '<p class="empty-state">No hay graduados registrados todavía.</p>' : `
            <div class="table-wrap"><table class="data-table">
              <thead><tr><th>Nombre</th><th>Programa</th><th>Fecha</th></tr></thead>
              <tbody>
                ${gradsRec.map((g) => `
                  <tr>
                    <td data-label="Nombre"><strong>${escapeHtml(g.nombre_completo)}</strong></td>
                    <td data-label="Programa">${escapeHtml(g.programas?.nombre || '')}</td>
                    <td data-label="Fecha">${formatDateES(g.fecha_graduacion)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table></div>
          `}
        </div>
      ` : ''}

      ${canMin ? `
        <div class="card">
          <div class="card-title">
            <span>Procesos de ministerio en curso</span>
            <a href="#/ministerios" class="btn btn-secondary btn-sm">Ir a Ministerios</a>
          </div>
          ${procCurso.length === 0 ? '<p class="empty-state">No hay procesos en curso.</p>' : `
            <div class="table-wrap"><table class="data-table">
              <thead><tr><th>Persona</th><th>Ministerio</th><th>Inicio</th><th>Estado</th></tr></thead>
              <tbody>
                ${procCurso.map((p) => `
                  <tr>
                    <td data-label="Persona"><strong>${escapeHtml(p.nombre_completo)}</strong></td>
                    <td data-label="Ministerio">${escapeHtml(p.ministerios?.nombre || '')}</td>
                    <td data-label="Inicio">${formatDateES(p.fecha_inicio)}</td>
                    <td data-label="Estado"><span class="badge badge-info">${escapeHtml(p.estado)}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table></div>
          `}
        </div>
      ` : ''}
    `;
  }

  // =========================================================================
  // APARTADO 1: VISITANTES
  // =========================================================================

  async function renderVisitantesView(container) {
    const isAdmin = sessionState.profile.rol === 'admin';
    let visitantes = [];
    let personasList = [];
    const filters = { nombre: '', fecha: '', contacto: 'todos', soloPendientes: false };

    async function loadData() {
      const { data, error } = await db
        .from('visitantes')
        .select(`
          id, persona_id, nombre_completo, lugar_residencia, telefono,
          fecha_visita, invitado_por, desea_contacto,
          autorizacion_datos, fecha_autorizacion, created_at,
          seguimientos_visitantes (id, nota, fecha_seguimiento, autor_nombre, created_at)
        `)
        .order('fecha_visita', { ascending: false })
        .order('created_at', { ascending: false });

      if (error) { showToast('Error al cargar visitantes: ' + error.message, 'error'); return; }

      visitantes = (data || []).map((v) => ({
        ...v,
        seguimientos_visitantes: (v.seguimientos_visitantes || []).sort((a, b) =>
          String(b.fecha_seguimiento).localeCompare(String(a.fecha_seguimiento))
        )
      }));

      if (isAdmin) {
        const { data: pers } = await db.from('personas').select('id, nombre_completo, telefono, lugar_residencia').order('nombre_completo');
        personasList = pers || [];
      }
    }

    function openFormModal(existing = null) {
      const isEdit = Boolean(existing);
      openModal(isEdit ? 'Editar Visitante' : 'Registrar Nuevo Visitante', `
        <form id="visitante-form">
          ${isAdmin && !isEdit && personasList.length > 0 ? `
            <div class="form-group">
              <label for="v-persona">Vincular con persona existente (opcional)</label>
              <select id="v-persona" class="form-control">
                <option value="">-- Crear nuevo registro de persona --</option>
                ${personasList.map((p) => `<option value="${p.id}">${escapeHtml(p.nombre_completo)}</option>`).join('')}
              </select>
            </div>
          ` : ''}
          <div class="form-group">
            <label for="v-nombre">Nombre completo *</label>
            <input id="v-nombre" class="form-control" required value="${escapeHtml(existing?.nombre_completo || '')}" />
          </div>
          <div class="form-grid">
            <div class="form-group">
              <label for="v-residencia">Lugar de residencia *</label>
              <input id="v-residencia" class="form-control" required value="${escapeHtml(existing?.lugar_residencia || '')}" />
            </div>
            <div class="form-group">
              <label for="v-telefono">Número de teléfono *</label>
              <input id="v-telefono" type="tel" class="form-control" required value="${escapeHtml(existing?.telefono || '')}" />
            </div>
          </div>
          <div class="form-grid">
            <div class="form-group">
              <label for="v-fecha">Fecha de visita *</label>
              <input id="v-fecha" type="date" class="form-control" required value="${existing?.fecha_visita || todayISO()}" />
            </div>
            <div class="form-group">
              <label for="v-invitado">¿Quién le invitó a la iglesia?</label>
              <input id="v-invitado" class="form-control" value="${escapeHtml(existing?.invitado_por || '')}" />
            </div>
          </div>
          <div class="form-group">
            <label for="v-contacto">¿Desea ser contactado? *</label>
            <select id="v-contacto" class="form-control">
              <option value="true" ${existing?.desea_contacto !== false ? 'selected' : ''}>Sí</option>
              <option value="false" ${existing?.desea_contacto === false ? 'selected' : ''}>No</option>
            </select>
          </div>
          <div class="checkbox-box">
            <input type="checkbox" id="v-autorizacion" required ${existing?.autorizacion_datos ? 'checked' : ''} />
            <div>
              <label for="v-autorizacion"><strong>La persona autorizó el registro de sus datos *</strong></label>
              <div style="margin-top:6px;">
                <label for="v-fecha-aut" style="font-size:0.84rem;">Fecha de autorización:</label>
                <input type="date" id="v-fecha-aut" class="form-control" required value="${existing?.fecha_autorizacion || todayISO()}" />
              </div>
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-block" id="v-submit-btn">
            ${isEdit ? 'Guardar cambios' : 'Registrar visitante'}
          </button>
        </form>
      `, (close) => {
        const personaSel = document.getElementById('v-persona');
        if (personaSel) {
          personaSel.addEventListener('change', () => {
            const p = personasList.find((x) => x.id === personaSel.value);
            if (p) {
              document.getElementById('v-nombre').value = p.nombre_completo || '';
              document.getElementById('v-telefono').value = p.telefono || '';
              document.getElementById('v-residencia').value = p.lugar_residencia || '';
            }
          });
        }

        document.getElementById('visitante-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          if (!document.getElementById('v-autorizacion').checked) {
            showToast('Debe confirmar la autorización de datos.', 'error');
            return;
          }
          const btn = document.getElementById('v-submit-btn');
          btn.disabled = true;

          try {
            const nombre = document.getElementById('v-nombre').value.trim();
            const residencia = document.getElementById('v-residencia').value.trim();
            const telefono = document.getElementById('v-telefono').value.trim();
            const fechaVisita = document.getElementById('v-fecha').value;
            const invitado = document.getElementById('v-invitado').value.trim();
            const deseaContacto = document.getElementById('v-contacto').value === 'true';
            const fechaAut = document.getElementById('v-fecha-aut').value;

            if (isEdit) {
              const { error } = await db.from('visitantes').update({
                nombre_completo: nombre,
                lugar_residencia: residencia,
                telefono,
                fecha_visita: fechaVisita,
                invitado_por: invitado,
                desea_contacto: deseaContacto,
                autorizacion_datos: true,
                fecha_autorizacion: fechaAut
              }).eq('id', existing.id);
              if (error) throw error;
              showToast('Visitante actualizado.', 'success');
            } else {
              const personaId = await ensurePersona({
                personaId: personaSel ? personaSel.value || null : null,
                nombre, telefono, residencia,
                autorizacion: true,
                fechaAutorizacion: fechaAut,
                userId: sessionState.user.id
              });
              const { error } = await db.from('visitantes').insert({
                persona_id: personaId,
                nombre_completo: nombre,
                lugar_residencia: residencia,
                telefono,
                fecha_visita: fechaVisita,
                invitado_por: invitado,
                desea_contacto: deseaContacto,
                autorizacion_datos: true,
                fecha_autorizacion: fechaAut,
                registrado_por: sessionState.user.id
              });
              if (error) throw error;
              showToast('Visitante registrado.', 'success');
            }
            close();
            await loadData();
            renderList();
          } catch (err) {
            showToast('Error: ' + err.message, 'error');
            btn.disabled = false;
          }
        });
      });
    }

    function openSeguimientoModal(visitante) {
      const notas = visitante.seguimientos_visitantes || [];
      openModal(`Seguimiento: ${visitante.nombre_completo}`, `
        <form id="seg-form" style="margin-bottom:18px;">
          <div class="form-group">
            <label for="seg-fecha">Fecha del seguimiento</label>
            <input id="seg-fecha" type="date" class="form-control" required value="${todayISO()}" />
          </div>
          <div class="form-group">
            <label for="seg-nota">Nota de seguimiento realizado *</label>
            <textarea id="seg-nota" class="form-control" required placeholder="Ej: Se le llamó, agradeció la bienvenida y confirmó asistencia."></textarea>
          </div>
          <button type="submit" class="btn btn-primary btn-block" id="seg-save-btn">Agregar nota al historial</button>
        </form>
        <h4 style="margin:0 0 10px; color:var(--color-primary);">Historial (${notas.length})</h4>
        ${notas.length === 0 ? '<p class="empty-state">Sin notas de seguimiento todavía.</p>' : `
          <div class="timeline">
            ${notas.map((n) => `
              <div class="timeline-item">
                <div style="font-size:0.82rem; color:var(--text-secondary); margin-bottom:4px;">
                  <strong>${formatDateES(n.fecha_seguimiento)}</strong> • Por: ${escapeHtml(n.autor_nombre || 'Líder')}
                </div>
                <div>${escapeHtml(n.nota)}</div>
              </div>
            `).join('')}
          </div>
        `}
      `, () => {
        document.getElementById('seg-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = document.getElementById('seg-save-btn');
          btn.disabled = true;
          const { error } = await db.from('seguimientos_visitantes').insert({
            visitante_id: visitante.id,
            fecha_seguimiento: document.getElementById('seg-fecha').value,
            nota: document.getElementById('seg-nota').value.trim(),
            autor_id: sessionState.user.id,
            autor_nombre: sessionState.profile.nombre_completo
          });
          if (error) {
            showToast('Error al guardar nota: ' + error.message, 'error');
            btn.disabled = false;
            return;
          }
          showToast('Nota agregada al historial.', 'success');
          await loadData();
          renderList();
          const updated = visitantes.find((x) => x.id === visitante.id);
          if (updated) openSeguimientoModal(updated);
        });
      });
    }

    function renderList() {
      const listWrap = document.getElementById('visitantes-list-wrap');
      if (!listWrap) return;

      const lista = visitantes.filter((v) => {
        if (filters.nombre && !v.nombre_completo.toLowerCase().includes(filters.nombre.toLowerCase())) return false;
        if (filters.fecha && v.fecha_visita !== filters.fecha) return false;
        if (filters.contacto === 'si' && !v.desea_contacto) return false;
        if (filters.contacto === 'no' && v.desea_contacto) return false;
        if (filters.soloPendientes) {
          const sinNotas = !v.seguimientos_visitantes || v.seguimientos_visitantes.length === 0;
          if (!(v.desea_contacto && sinNotas)) return false;
        }
        return true;
      });

      if (lista.length === 0) {
        listWrap.innerHTML = '<div class="card empty-state">No hay visitantes que coincidan con los filtros.</div>';
        return;
      }

      listWrap.innerHTML = `
        <div class="card">
          <div class="table-wrap"><table class="data-table">
            <thead>
              <tr>
                <th>Nombre y Residencia</th>
                <th>Teléfono</th>
                <th>Fecha Visita</th>
                <th>Invitado por</th>
                <th>¿Contactar?</th>
                <th>Seguimiento</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              ${lista.map((v) => {
                const wa = cleanPhoneForWhatsApp(v.telefono);
                const tel = cleanPhoneForTel(v.telefono);
                const notas = v.seguimientos_visitantes || [];
                const pendiente = v.desea_contacto && notas.length === 0;
                return `
                  <tr>
                    <td data-label="Visitante">
                      <strong>${escapeHtml(v.nombre_completo)}</strong><br />
                      <small style="color:var(--text-secondary);">${escapeHtml(v.lugar_residencia)}</small>
                    </td>
                    <td data-label="Teléfono">
                      <div class="phone-actions">
                        <span>${escapeHtml(v.telefono)}</span>
                        ${wa ? `<a class="btn btn-whatsapp btn-sm" href="https://wa.me/${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
                        ${tel ? `<a class="btn btn-secondary btn-sm" href="tel:${tel}">Llamar</a>` : ''}
                      </div>
                    </td>
                    <td data-label="Fecha visita">${formatDateES(v.fecha_visita)}</td>
                    <td data-label="Invitado por">${escapeHtml(v.invitado_por || '—')}</td>
                    <td data-label="¿Contactar?">${v.desea_contacto ? '<span class="badge badge-success">Sí</span>' : '<span class="badge badge-muted">No</span>'}</td>
                    <td data-label="Seguimiento">${pendiente ? '<span class="badge badge-warning">Pendiente</span>' : `<span class="badge badge-info">${notas.length} nota(s)</span>`}</td>
                    <td class="td-actions">
                      <button class="btn btn-primary btn-sm" data-action="seg" data-id="${v.id}">Seguimiento</button>
                      <button class="btn btn-secondary btn-sm" data-action="edit" data-id="${v.id}">Editar</button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table></div>
        </div>
      `;

      listWrap.querySelectorAll('[data-action="seg"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const vis = visitantes.find((x) => x.id === btn.dataset.id);
          if (vis) openSeguimientoModal(vis);
        });
      });
      listWrap.querySelectorAll('[data-action="edit"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const vis = visitantes.find((x) => x.id === btn.dataset.id);
          if (vis) openFormModal(vis);
        });
      });
    }

    await loadData();

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>Registro de Nuevos Visitantes</h2>
          <p>Bienvenida, contacto rápido y seguimiento pastoral</p>
        </div>
        <button class="btn btn-primary" id="btn-nuevo-visitante">+ Nuevo Visitante</button>
      </div>
      <div class="card">
        <div class="filters-bar">
          <div class="form-group" style="margin:0;">
            <label for="f-vis-nombre">Buscar por nombre</label>
            <input id="f-vis-nombre" class="form-control" placeholder="Escribe un nombre..." />
          </div>
          <div class="form-group" style="margin:0;">
            <label for="f-vis-fecha">Fecha de visita</label>
            <input id="f-vis-fecha" type="date" class="form-control" />
          </div>
          <div class="form-group" style="margin:0;">
            <label for="f-vis-contacto">¿Desea ser contactado?</label>
            <select id="f-vis-contacto" class="form-control">
              <option value="todos">Todos</option>
              <option value="si">Sí</option>
              <option value="no">No</option>
            </select>
          </div>
          <div class="form-group" style="margin:0;">
            <label style="display:flex; align-items:center; gap:8px; min-height:44px; cursor:pointer;">
              <input type="checkbox" id="f-vis-pendientes" style="width:20px; height:20px;" />
              Solo pendientes de seguimiento
            </label>
          </div>
        </div>
      </div>
      <div id="visitantes-list-wrap"></div>
    `;

    document.getElementById('btn-nuevo-visitante').addEventListener('click', () => openFormModal(null));
    document.getElementById('f-vis-nombre').addEventListener('input', (e) => { filters.nombre = e.target.value; renderList(); });
    document.getElementById('f-vis-fecha').addEventListener('change', (e) => { filters.fecha = e.target.value; renderList(); });
    document.getElementById('f-vis-contacto').addEventListener('change', (e) => { filters.contacto = e.target.value; renderList(); });
    document.getElementById('f-vis-pendientes').addEventListener('change', (e) => { filters.soloPendientes = e.target.checked; renderList(); });

    renderList();
  }

  // =========================================================================
  // APARTADO 2: GRADUADOS
  // =========================================================================

  async function renderGraduadosView(container) {
    const isAdmin = sessionState.profile.rol === 'admin';
    let programas = [];
    let graduados = [];
    let personasList = [];
    let activeProgramaId = null;
    let searchNombre = '';
    let filterAnio = '';

    async function loadData() {
      const { data: progs, error: progErr } = await db.from('programas').select('id, codigo, nombre, orden').eq('activo', true).order('orden');
      if (progErr) { showToast('Error al cargar programas: ' + progErr.message, 'error'); return; }
      programas = progs || [];
      if (!activeProgramaId && programas.length > 0) activeProgramaId = programas[0].id;

      const { data: grads, error: gradErr } = await db
        .from('graduados')
        .select('id, persona_id, programa_id, nombre_completo, fecha_graduacion, foto_path, autorizacion_datos, fecha_autorizacion')
        .order('fecha_graduacion', { ascending: false });
      if (gradErr) { showToast('Error al cargar graduados: ' + gradErr.message, 'error'); return; }

      const list = grads || [];
      await Promise.all(list.map(async (g) => {
        g._signedPhotoUrl = g.foto_path ? await getSignedUrl('fotos-personas', g.foto_path) : null;
      }));
      graduados = list;

      if (isAdmin) {
        const { data: pers } = await db.from('personas').select('id, nombre_completo').order('nombre_completo');
        personasList = pers || [];
      }
    }

    function openFormModal(existing = null) {
      const isEdit = Boolean(existing);
      openModal(isEdit ? 'Editar Graduado' : 'Registrar Graduado', `
        <form id="graduado-form">
          ${isAdmin && !isEdit && personasList.length > 0 ? `
            <div class="form-group">
              <label for="g-persona">Vincular con persona existente (opcional)</label>
              <select id="g-persona" class="form-control">
                <option value="">-- Crear nuevo registro de persona --</option>
                ${personasList.map((p) => `<option value="${p.id}">${escapeHtml(p.nombre_completo)}</option>`).join('')}
              </select>
            </div>
          ` : ''}
          <div class="form-group">
            <label for="g-nombre">Nombre completo *</label>
            <input id="g-nombre" class="form-control" required value="${escapeHtml(existing?.nombre_completo || '')}" />
          </div>
          <div class="form-grid">
            <div class="form-group">
              <label for="g-programa">Programa finalizado *</label>
              <select id="g-programa" class="form-control" required>
                ${programas.map((p) => `<option value="${p.id}" ${(existing?.programa_id || activeProgramaId) === p.id ? 'selected' : ''}>${escapeHtml(p.nombre)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label for="g-fecha">Fecha de graduación *</label>
              <input id="g-fecha" type="date" class="form-control" required value="${existing?.fecha_graduacion || todayISO()}" />
            </div>
          </div>
          <div class="form-group">
            <label for="g-foto">Fotografía (se reduce automáticamente desde el celular)</label>
            <input id="g-foto" type="file" accept="image/*" capture="environment" class="form-control" />
          </div>
          <div class="checkbox-box">
            <input type="checkbox" id="g-autorizacion" required ${existing?.autorizacion_datos ? 'checked' : ''} />
            <div>
              <label for="g-autorizacion"><strong>Autoriza el uso de su fotografía y datos *</strong></label>
              <div style="margin-top:6px;">
                <label for="g-fecha-aut" style="font-size:0.84rem;">Fecha de autorización:</label>
                <input type="date" id="g-fecha-aut" class="form-control" required value="${existing?.fecha_autorizacion || todayISO()}" />
              </div>
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-block" id="g-submit-btn">
            ${isEdit ? 'Guardar cambios' : 'Registrar graduado'}
          </button>
        </form>
      `, (close) => {
        const personaSel = document.getElementById('g-persona');
        if (personaSel) {
          personaSel.addEventListener('change', () => {
            const p = personasList.find((x) => x.id === personaSel.value);
            if (p) document.getElementById('g-nombre').value = p.nombre_completo;
          });
        }

        document.getElementById('graduado-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          if (!document.getElementById('g-autorizacion').checked) {
            showToast('Debe confirmar la autorización.', 'error');
            return;
          }
          const btn = document.getElementById('g-submit-btn');
          btn.disabled = true;

          try {
            const nombre = document.getElementById('g-nombre').value.trim();
            const programaId = document.getElementById('g-programa').value;
            const fechaGrad = document.getElementById('g-fecha').value;
            const fechaAut = document.getElementById('g-fecha-aut').value;
            const file = document.getElementById('g-foto').files[0];

            let fotoPath = existing?.foto_path || null;
            if (file) {
              const blob = await compressImageFile(file, 800, 0.82);
              const newPath = `graduados/${generateUUID()}.jpg`;
              const { error: upErr } = await db.storage.from('fotos-personas').upload(newPath, blob, { contentType: 'image/jpeg' });
              if (upErr) throw upErr;
              if (fotoPath && fotoPath !== newPath) await db.storage.from('fotos-personas').remove([fotoPath]);
              fotoPath = newPath;
            }

            if (isEdit) {
              const { error } = await db.from('graduados').update({
                nombre_completo: nombre,
                programa_id: programaId,
                fecha_graduacion: fechaGrad,
                foto_path: fotoPath,
                autorizacion_datos: true,
                fecha_autorizacion: fechaAut
              }).eq('id', existing.id);
              if (error) throw error;
              showToast('Graduado actualizado.', 'success');
            } else {
              const personaId = await ensurePersona({
                personaId: personaSel ? personaSel.value || null : null,
                nombre,
                autorizacion: true,
                fechaAutorizacion: fechaAut,
                userId: sessionState.user.id
              });
              const { error } = await db.from('graduados').insert({
                persona_id: personaId,
                programa_id: programaId,
                nombre_completo: nombre,
                fecha_graduacion: fechaGrad,
                foto_path: fotoPath,
                autorizacion_datos: true,
                fecha_autorizacion: fechaAut,
                registrado_por: sessionState.user.id
              });
              if (error) throw error;
              showToast('Graduado registrado.', 'success');
            }

            activeProgramaId = programaId;
            close();
            await loadData();
            renderUI();
          } catch (err) {
            showToast('Error: ' + err.message, 'error');
            btn.disabled = false;
          }
        });
      });
    }

    function renderCards() {
      const cardsRoot = document.getElementById('graduados-cards-root');
      if (!cardsRoot) return;
      const activeProg = programas.find((p) => p.id === activeProgramaId);
      const filtrados = graduados.filter((g) => {
        if (g.programa_id !== activeProgramaId) return false;
        if (searchNombre && !g.nombre_completo.toLowerCase().includes(searchNombre.toLowerCase())) return false;
        if (filterAnio && !String(g.fecha_graduacion).startsWith(filterAnio)) return false;
        return true;
      });

      if (filtrados.length === 0) {
        cardsRoot.innerHTML = `<div class="card empty-state">No hay graduados en ${escapeHtml(activeProg?.nombre || 'este programa')} con los filtros actuales.</div>`;
        return;
      }

      cardsRoot.innerHTML = `
        <div class="cards-grid">
          ${filtrados.map((g) => `
            <div class="person-card">
              ${g._signedPhotoUrl
                ? `<img class="person-photo" src="${g._signedPhotoUrl}" alt="${escapeHtml(g.nombre_completo)}" />`
                : `<div class="person-photo-placeholder">Sin fotografía</div>`
              }
              <div class="person-card-body">
                <strong style="font-size:1.05rem; color:var(--color-primary);">${escapeHtml(g.nombre_completo)}</strong>
                <div><span class="badge badge-info">${escapeHtml(activeProg?.nombre || '')}</span></div>
                <small style="color:var(--text-secondary);">Graduación: ${formatDateES(g.fecha_graduacion)}</small>
              </div>
              <div class="person-card-actions">
                <button class="btn btn-secondary btn-sm" style="flex:1;" data-edit="${g.id}">Editar</button>
                <button class="btn btn-danger btn-sm" data-del="${g.id}">Eliminar</button>
              </div>
            </div>
          `).join('')}
        </div>
      `;

      cardsRoot.querySelectorAll('[data-edit]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = graduados.find((x) => x.id === btn.dataset.edit);
          if (item) openFormModal(item);
        });
      });

      cardsRoot.querySelectorAll('[data-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const item = graduados.find((x) => x.id === btn.dataset.del);
          if (!item || !confirm(`¿Eliminar a ${item.nombre_completo}?`)) return;
          const { error } = await db.from('graduados').delete().eq('id', item.id);
          if (error) { showToast('Error al eliminar: ' + error.message, 'error'); return; }
          if (item.foto_path) await db.storage.from('fotos-personas').remove([item.foto_path]);
          showToast('Graduado eliminado.', 'success');
          await loadData();
          renderUI();
        });
      });
    }

    function renderUI() {
      const anios = Array.from(new Set(graduados.map((g) => String(g.fecha_graduacion).slice(0, 4)))).sort().reverse();
      container.innerHTML = `
        <div class="page-header">
          <div>
            <h2>Registro de Graduados</h2>
            <p>Programas de formación y discipulado</p>
          </div>
          <button class="btn btn-primary" id="btn-nuevo-graduado">+ Registrar Graduado</button>
        </div>

        <div class="tabs-row">
          ${programas.map((p) => `<button class="tab-btn ${p.id === activeProgramaId ? 'active' : ''}" data-prog="${p.id}">${escapeHtml(p.nombre)}</button>`).join('')}
        </div>

        <div class="card">
          <div class="filters-bar">
            <div class="form-group" style="margin:0;">
              <label for="f-grad-nombre">Buscar por nombre</label>
              <input id="f-grad-nombre" class="form-control" value="${escapeHtml(searchNombre)}" placeholder="Nombre del graduado..." />
            </div>
            <div class="form-group" style="margin:0;">
              <label for="f-grad-anio">Año de graduación</label>
              <select id="f-grad-anio" class="form-control">
                <option value="">Todos los años</option>
                ${anios.map((a) => `<option value="${a}" ${filterAnio === a ? 'selected' : ''}>${a}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>
        <div id="graduados-cards-root"></div>
      `;

      document.getElementById('btn-nuevo-graduado').addEventListener('click', () => openFormModal(null));
      container.querySelectorAll('[data-prog]').forEach((btn) => {
        btn.addEventListener('click', () => { activeProgramaId = btn.dataset.prog; renderUI(); });
      });
      document.getElementById('f-grad-nombre').addEventListener('input', (e) => { searchNombre = e.target.value; renderCards(); });
      document.getElementById('f-grad-anio').addEventListener('change', (e) => { filterAnio = e.target.value; renderCards(); });
      renderCards();
    }

    await loadData();
    renderUI();
  }

  // =========================================================================
  // APARTADO 3: INCORPORACIÓN A MINISTERIOS
  // =========================================================================

  async function renderMinisteriosView(container) {
    const isAdmin = sessionState.profile.rol === 'admin';
    let ministerios = [];
    let activeMinisterioId = null;
    let procesos = [];
    let personasList = [];
    let reqImageUrl = null;

    function badgeEstado(estado) {
      if (estado === 'Completado') return 'badge-success';
      if (estado === 'En proceso') return 'badge-info';
      if (estado === 'Pausado') return 'badge-warning';
      if (estado === 'Cancelado') return 'badge-danger';
      return 'badge-muted';
    }

    async function loadMinisterios() {
      const { data, error } = await db.from('ministerios').select('id, nombre, descripcion, requisitos_imagen_path, activo').eq('activo', true).order('nombre');
      if (error) { showToast('Error al cargar ministerios: ' + error.message, 'error'); return; }
      ministerios = data || [];
      if (!activeMinisterioId || !ministerios.some((m) => m.id === activeMinisterioId)) {
        activeMinisterioId = ministerios[0]?.id || null;
      }
    }

    async function loadDetalle() {
      if (!activeMinisterioId) { procesos = []; reqImageUrl = null; return; }
      const activeMin = ministerios.find((m) => m.id === activeMinisterioId);
      reqImageUrl = activeMin?.requisitos_imagen_path ? await getSignedUrl('requisitos-ministerios', activeMin.requisitos_imagen_path) : null;

      const { data, error } = await db
        .from('ministerio_procesos')
        .select('id, ministerio_id, persona_id, nombre_completo, foto_path, fecha_inicio, fecha_fin, estado, fecha_incorporaci
