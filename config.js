export const APP_CONFIG = {
  // 1. CREDENCIALES DE SUPABASE (solo URL y anon key; NUNCA uses service_role aquí)
  supabaseUrl: 'https://vdwivdvrsvkgumdqxqay.supabase.co',
  supabaseAnonKey: 'sb_publishable_5kA3kjPEWGXYHa3uNeNaIQ_yr7XmWKP',

  // 2. DATOS DE LA IGLESIA
  iglesia: {
    nombre: 'Iglesia Vida Nueva',
    subtitulo: 'Plataforma Interna de Seguimiento y Servicio',
    // Puedes poner la URL de tu logo o dejar '' para mostrar un ícono por defecto
    logoUrl: '',
    // Código de país para enlaces de WhatsApp (ej: '502' Guatemala, '52' México, '57' Colombia, '34' España)
    codigoPaisTelefono: '502',
    // Colores personalizables (azul oscuro y dorado por defecto)
    colores: {
      primario: '#142b47',
      primarioHover: '#1d3c63',
      acento: '#c99732',
      acentoClaro: '#fdf6e7'
    }
  },

  // 3. PROGRAMAS DE FORMACIÓN (referencia visual; los registros reales viven en la tabla programas)
  programas: [
    'Conéctate 1',
    'Conéctate 2',
    'Discipulado 1',
    'Discipulado 2'
  ],

  // 4. MINISTERIOS INICIALES DE REFERENCIA (el administrador puede agregar o quitar desde la plataforma)
  ministeriosIniciales: [
    'Alabanza',
    'Ujieres',
    'Niños',
    'Jóvenes',
    'Multimedia'
  ],

  // Expiración de URLs firmadas en segundos (corta duración por seguridad)
  signedUrlExpiresIn: 300
};
