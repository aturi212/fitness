-- Fotos de perfil privadas: solo las ve su dueño. Aplicar DESPUÉS de publicar
-- la app v67, que las baja con la sesión; las versiones anteriores usan la
-- dirección pública y se quedarían sin foto.
update storage.buckets set public = false where id = 'avatars';

drop policy if exists "avatars lectura publica" on storage.objects;
drop policy if exists "avatars lectura propia" on storage.objects;
create policy "avatars lectura propia" on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
