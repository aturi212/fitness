/* Punto de partida sin cuenta ni plan: todo vacío. Las rutinas de cada usuario
   están en su cuenta (tablas routines y plan); aquí nunca van datos de nadie. */
window.ROUTINES = {
  goals: {},
  plan: { blocks: [] },
  currentPlan: null,
  weeklySchedule: {},
  routines: { rest: { name: 'Descanso', tag: 'REST', muscleGroups: [], exercises: [] } },
};
