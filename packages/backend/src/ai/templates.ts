/**
 * Mensajes aprobados para momentos sensibles. La IA NUNCA improvisa estos
 * textos (decir "es viable", cerrar, derivar). Solo `ask_more` deja texto libre.
 * Tono Prats & Simon: español rioplatense, cordial, profesional, claro.
 */
export const templates = {
  saludo:
    'Hola, soy el asistente de Prats & Simon Abogados. Contame brevemente tu consulta y te ayudo a ver cómo seguir.',
  viable:
    'Por lo que me contás, tu caso es algo que podemos ayudarte a resolver. ¿Querés que coordinemos una cita con un asesor para verlo en detalle?',
  cierreAmable:
    'Gracias por escribirnos. Quedamos a tu disposición para cuando lo necesites.',
  hostil:
    'Entiendo. Cerramos la conversación por acá. Si más adelante necesitás ayuda, escribinos cuando quieras.',
  derivacion:
    'Dejame que te ponga en contacto con un asesor del estudio para que te acompañe con tu consulta. En un momento te escriben.',
} as const;

export type TemplateKey = keyof typeof templates;
