# MUSIO

MUSIO — музыкальный веб-интерфейс с авторизацией, избранным, плейлистами и аудиоплеером.

## Запуск локально
Открой `index.html` через локальный статический сервер (например, Live Server). Для работы аккаунтов и сохранения данных требуется подключение к Supabase.

## Публикация через GitHub Pages
1. Открой Settings → Pages в репозитории.
2. В разделе Build and deployment выбери Deploy from a branch.
3. Выбери ветку `main` и папку `/ (root)`, затем Save.
4. Дождись завершения публикации.

## Supabase
Frontend использует Supabase Auth и таблицы `tracks`, `favorites`, `playlists`, `profiles`, `playlist_tracks`. В браузере используется только publishable key. Не добавляй service_role key в клиентский код.

Чтобы каталог показывал музыку, добавь записи в таблицу `tracks` с легальными доступными аудиоссылками в `audio_url`. Не загружай защищённую авторским правом музыку без разрешения.

## Технологии
- HTML, CSS, vanilla JavaScript
- Supabase Auth + PostgreSQL с RLS
- GitHub Pages
