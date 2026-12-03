#!/bin/sh
# Submit all sitemap URLs to IndexNow (Bing, Yandex, Seznam, Naver...). No account needed.
# Key file (<KEY>.txt) is deployed under the site path, so keyLocation must point there.
cd "$(dirname "$0")"
KEY=$(ls *.txt | grep -E '^[0-9a-f]{32}\.txt$' | head -1 | sed 's/\.txt$//')
BASE="https://curpowsto.github.io/claude-settings-doctor/"
URLS=$(grep -o '<loc>[^<]*</loc>' sitemap.xml | sed 's/<\/*loc>//g' | sed 's/.*/"&"/' | paste -sd, -)
curl -s -w "\nHTTP %{http_code}\n" -X POST https://api.indexnow.org/indexnow \
  -H 'Content-Type: application/json; charset=utf-8' \
  -d "{\"host\":\"curpowsto.github.io\",\"key\":\"$KEY\",\"keyLocation\":\"${BASE}$KEY.txt\",\"urlList\":[$URLS]}"
