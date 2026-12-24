-- S-2 step 1: store the full symptom video for the shop (design note PR #43,
-- section 5.1).
--
-- New private bucket `symptom-videos`, same settings style as
-- garage-vehicle-media (20261012173000). Paths are `chat-<uuid>.<ext>`.
-- Shops see the video only through a signed link made at view time by
-- referral-media-sign (service role), so no read rule is added here.
--
-- The upload rule follows the shape of the existing `chat-` upload rule on
-- damage-photos (anon + authenticated, `chat-` prefix named explicitly).
-- Insert only: the browser never reads the video back.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'symptom-videos',
  'symptom-videos',
  false,
  52428800,
  array['video/webm', 'video/mp4', 'video/quicktime']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Customers can upload a symptom video"
  on storage.objects for insert
  to anon, authenticated
  with check (
    bucket_id = 'symptom-videos'
    and name like 'chat-%'
  );

-- Path of the stored video. Existing rows stay NULL. Applied by the deploy
-- workflow on merge. The app only sends video_path when there is one, so a
-- short gap between the two deploys is safe.
alter table public.diagnostic_sessions
  add column if not exists video_path text;

alter table public.referral_packages
  add column if not exists video_path text;
