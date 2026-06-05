import type { Materia } from '@pys/shared';

/**
 * Criterios de calificación/viabilidad POR MATERIA. La IA no asigna viabilidad
 * fuera de estos criterios (se inyectan en el system prompt como guía estricta).
 *
 * ⚠️ BORRADOR — requiere revisión de abogado (spec §4.4, plan de contingencia).
 * Fuente de verdad real = `diagra de flujo.pen` (lógica n8n), inaccesible al
 * implementar (Pencil no conectada). Estos criterios son PROVISORIOS: reemplazar
 * apenas se pueda leer el diagrama. No usar como verdad legal.
 */
export interface MateriaRule {
  materia: Materia;
  /** Qué debe averiguar la IA para calificar el caso. */
  preguntasClave: string[];
  /** Qué hace al caso viable. */
  criteriosViable: string[];
  /** Qué lo descarta. */
  criteriosNoViable: string[];
}

// BORRADOR — requiere revisión de abogado
export const MATERIA_RULES: Record<Materia, MateriaRule> = {
  jubilaciones: {
    materia: 'jubilaciones',
    preguntasClave: ['edad', 'años de aportes', 'situación laboral actual (en relación de dependencia / autónomo / sin aportes)', 'si ya inició trámite en ANSES'],
    criteriosViable: ['está en edad jubilatoria o próxima', 'le faltan aportes y consulta por moratoria', 'le rechazaron un trámite y quiere reclamar'],
    criteriosNoViable: ['solo pide información general sin intención de iniciar trámite', 'ya tiene la jubilación otorgada y sin conflicto'],
  },
  pension: {
    materia: 'pension',
    preguntasClave: ['vínculo con el causante (cónyuge/conviviente/hijo)', 'fallecimiento o invalidez', 'si el causante tenía aportes'],
    criteriosViable: ['pensión derivada por fallecimiento de quien tenía aportes', 'pensión por invalidez con documentación médica', 'rechazo de pensión a reclamar'],
    criteriosNoViable: ['sin vínculo acreditable con el causante', 'consulta meramente informativa'],
  },
  art: {
    materia: 'art',
    preguntasClave: ['fecha del accidente o enfermedad laboral', 'si fue en el trabajo o in itinere', 'si tiene secuelas/incapacidad', 'si la ART ya lo evaluó'],
    criteriosViable: ['accidente laboral o in itinere con secuelas', 'enfermedad profesional', 'ART rechazó cobertura o subvaluó incapacidad'],
    criteriosNoViable: ['sin relación laboral registrada ni informal acreditable', 'sin secuelas ni incapacidad'],
  },
  despidos: {
    materia: 'despidos',
    preguntasClave: ['si estaba registrado (en blanco/negro/gris)', 'antigüedad', 'fecha y motivo del despido', 'si le pagaron liquidación'],
    criteriosViable: ['despido sin causa sin indemnización', 'trabajo no registrado o mal registrado', 'despido con liquidación incompleta', 'dentro del plazo de prescripción (2 años)'],
    criteriosNoViable: ['renuncia voluntaria sin presiones', 'prescripción cumplida', 'ya cobró liquidación completa y conforme'],
  },
  transito: {
    materia: 'transito',
    preguntasClave: ['fecha del siniestro', 'si hubo lesiones', 'si tiene seguro / la otra parte tiene seguro', 'si hizo denuncia o tiene constancias'],
    criteriosViable: ['accidente con lesiones', 'daños materiales con responsable identificable', 'dentro del plazo de prescripción'],
    criteriosNoViable: ['fue el único responsable sin daños a reclamar', 'prescripción cumplida', 'sin forma de identificar al responsable'],
  },
  multas: {
    materia: 'multas',
    preguntasClave: ['jurisdicción (CABA/PBA/nacional)', 'tipo de infracción', 'si ya está firme o en instancia de descargo', 'monto'],
    criteriosViable: ['multa apelable dentro de plazo', 'acumulación de infracciones con riesgo de inhabilitación', 'error en la notificación o el acta'],
    criteriosNoViable: ['multa firme sin vía recursiva', 'monto menor donde el costo supera el beneficio'],
  },
  veraz: {
    materia: 'veraz',
    preguntasClave: ['qué deuda figura', 'si la deuda es real o prescripta', 'antigüedad de la información', 'si ya reclamó al banco/entidad'],
    criteriosViable: ['información crediticia desactualizada o errónea', 'deuda prescripta aún informada', 'daño concreto por figurar (rechazo de crédito)'],
    criteriosNoViable: ['deuda vigente, real y correctamente informada'],
  },
  general: {
    materia: 'general',
    preguntasClave: ['descripción del problema', 'si hay un conflicto legal concreto', 'urgencia y plazos'],
    criteriosViable: ['conflicto legal concreto dentro de las áreas del estudio'],
    criteriosNoViable: ['consulta fuera de las materias del estudio', 'sin conflicto legal real'],
  },
};
