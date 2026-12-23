// Borrado de una cuenta y de todo lo suyo. Recibe el cliente ya hecho (service
// role) para poder probarlo en local: tests/delete_account.test.mjs.
//
// Las tablas NO se listan aquí: todas cuelgan de auth.users con ON DELETE
// CASCADE, así que borrar el usuario se lo lleva todo en una sola operación.
// Una tabla nueva con datos de usuario tiene que llevar ese mismo CASCADE.

const POR_TANDA = 100;

// Las fotos van primero: el Storage no cae en cascada, y si fallara después de
// borrar el usuario quedarían públicas sin nadie que pudiera reintentarlo.
async function borrarFotos(admin: any, userId: string) {
  const fotos = admin.storage.from('avatars');
  for (;;) {
    const { data, error } = await fotos.list(userId, { limit: POR_TANDA });
    if (error) throw new Error(`fotos: ${error.message}`);
    if (!data?.length) return;
    const { data: borradas, error: eDel } = await fotos.remove(data.map((f: any) => `${userId}/${f.name}`));
    if (eDel) throw new Error(`fotos: ${eDel.message}`);
    if (!borradas?.length) throw new Error('fotos: no se ha podido borrar ninguna');
  }
}

// Los ejercicios que creó el usuario están en el catálogo común (los ve todo el
// mundo) y su nombre es texto suyo. Se quitan si nadie más los usa y no tienen
// ficha técnica; si alguien los usa se quedan, ya sin autor. Aquí la cuenta ya
// está borrada: un fallo se apunta en el log, pero no cambia la respuesta.
async function borrarEjercicios(admin: any, ids: string[]) {
  for (const id of ids) {
    let enUso = false;
    // exercise_notes y exercise_guides caen en cascada con el ejercicio, así
    // que hay que mirarlas antes. El resto de tablas lo impide la clave ajena.
    for (const tabla of ['exercise_notes', 'exercise_guides']) {
      const { count, error } = await admin.from(tabla)
        .select('exercise_id', { count: 'exact', head: true }).eq('exercise_id', id);
      if (error || count) { enUso = true; break; }
    }
    if (enUso) continue;
    const { error } = await admin.from('exercises').delete().eq('id', id);
    if (error && error.code !== '23503') console.error('delete-account ejercicio', id, error.message);
  }
}

export async function borrarCuenta(admin: any, userId: string) {
  const { data: propios, error: eEj } = await admin.from('exercises').select('id').eq('created_by', userId);
  if (eEj) throw new Error(`ejercicios: ${eEj.message}`);

  await borrarFotos(admin, userId);

  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) throw new Error(`usuario: ${error.message}`);

  await borrarEjercicios(admin, (propios ?? []).map((e: any) => e.id));
}
