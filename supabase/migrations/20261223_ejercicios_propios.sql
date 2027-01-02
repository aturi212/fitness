-- Los ejercicios que crea un usuario solo los ve él. El resto ve el catálogo
-- (sin autor), los que tienen ficha técnica (la ficha ya es de todos) y los
-- ajenos que YA tenga en sus entrenos, para no romper su historial.
-- Aplicar DESPUÉS de desplegar `chat` y de publicar la app v67, que ya saben
-- esquivar un id ocupado por un ejercicio que no ven.
drop policy if exists exercises_read on public.exercises;
create policy exercises_read on public.exercises for select to authenticated using (
  created_by is null
  or created_by = (select auth.uid())
  or id in (select g.exercise_id from public.exercise_guides g)
  or id in (select r.exercise_id from public.routine_exercises r where r.user_id = (select auth.uid()))
  or id in (select s.exercise_id from public.workout_sets s where s.user_id = (select auth.uid()))
  or id in (select n.exercise_id from public.exercise_notes n where n.user_id = (select auth.uid()))
);
