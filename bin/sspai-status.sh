#!/usr/bin/env bash
# 少数派稿件审核状态速查（文章 id=120570）
#
# 用途：给「每天查一次审核」定时任务用；也可手工执行。
# 依赖：curl + python3；凭据在 <repo>/.secrets/sspai/（未纳入 git）
#
# 输出：KEY=VALUE 行，便于脚本或 agent 直接读；最后一行为 STATE=...
#   STATE=published   已过审并公开（未登录访问文章页返回 200）
#   STATE=pending     仍在人工确认中（未登录 302 → /whoops）
#   STATE=rejected    被驳回（type=3 本次 / type=4 旧稿；并会打印最新退回通知）
#   STATE=unknown     取不到状态（网络/凭据/接口变了）
#
# 实测的 type 枚举（2026-12-17 复验）：
#   2 = 提交后的「待人工确认」(pending_audit)
#   3 = 已驳回（2026-12-16 21:09 有「投稿退回通知」，article_id=120570）
#   4 = 12-13 被驳回的旧稿 120569 当时的状态
set -uo pipefail

ARTICLE_ID="${SSPAI_ARTICLE_ID:-120570}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SEC_DIR="${SSPAI_SECRETS:-$REPO_DIR/.secrets/sspai}"
API="https://sspai.com/api/v1/matrix/editor/article/single/info/get?id=$ARTICLE_ID"
NOTIF_API="https://sspai.com/api/v1/information/user/notification/system/page/get"
PAGE="https://sspai.com/post/$ARTICLE_ID"

TOKEN_FILE="$SEC_DIR/token.txt"
COOKIE_FILE="$SEC_DIR/cookies.json"
if [ ! -f "$TOKEN_FILE" ] || [ ! -f "$COOKIE_FILE" ]; then
  echo "STATE=unknown"
  echo "REASON=凭据缺失：$SEC_DIR/{token.txt,cookies.json}"
  exit 0
fi

TOKEN="$(tr -d '[:space:]' < "$TOKEN_FILE")"
COOKIE="$(python3 - "$COOKIE_FILE" <<'PY'
import json,sys
ck=json.load(open(sys.argv[1]))
print('; '.join(f"{c['name']}={c['value']}" for c in ck))
PY
)"

curl_json() { # $1 = url
  curl -s -m 25 -H "authorization: Bearer $TOKEN" -H "Cookie: $COOKIE" \
    -H "Referer: https://sspai.com/write#$ARTICLE_ID" "$1" 2>/dev/null
}

# 1) 后台状态（登录态）
BODY="$(curl_json "$API")"
IFS=$'\x1f' read -r TYPE RELEASED TITLE BANNER <<<"$(printf '%s' "$BODY" | python3 -c '
import sys,json
SEP="\x1f"
try:
    d=(json.load(sys.stdin).get("data") or {})
    print(SEP.join([str(d.get("type","ERR")), str(d.get("released_at") or 0),
                    (d.get("title") or "-").replace("\n"," "), d.get("banner") or "-"]))
except Exception:
    print(SEP.join(["ERR","0","-","-"]))
' 2>/dev/null)"

# 2) 公开页是否可匿名访问（未登录 200 = 已公开）
HTTP_CODE="$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$PAGE" 2>/dev/null)"

# 3) 最新一条与本稿相关的系统通知（退回/通过都在这里）
NOTIF="$(curl_json "$NOTIF_API?limit=10&offset=0&created_at=$(date +%s)&has_bullet=true" | python3 -c '
import sys,json,re,html,datetime
try:
    data=json.load(sys.stdin).get("data") or []
    if isinstance(data,dict): data=data.get("list") or []
    for it in data:
        d=it.get("data") or {}
        if int(d.get("article_id") or 0)=='"$ARTICLE_ID"':
            t=it.get("template") or ""
            t=html.unescape(re.sub(r"<[^>]+>"," ",t))
            t=re.sub(r"\s+"," ",t).strip()
            ts=int(it.get("created_at") or 0)
            when=datetime.datetime.fromtimestamp(ts).strftime("%Y-%m-%d %H:%M") if ts else "?"
            print(f"{when}|{it.get(chr(104)+chr(101)+chr(97)+chr(100)+chr(101)+chr(114))}|{t[:180]}")
            break
except Exception:
    pass
' 2>/dev/null)"

echo "ID=$ARTICLE_ID"
echo "TYPE=${TYPE:-ERR}"
echo "RELEASED_AT=${RELEASED:-0}"
echo "TITLE=${TITLE:--}"
echo "BANNER=${BANNER:--}"
echo "PUBLIC_HTTP=$HTTP_CODE"
echo "URL=$PAGE"
[ -n "$NOTIF" ] && echo "NOTIF=$NOTIF"

if [ "$HTTP_CODE" = "200" ]; then
  echo "STATE=published"
elif [ "${TYPE:-}" = "3" ] || [ "${TYPE:-}" = "4" ]; then
  echo "STATE=rejected"
elif [ "${TYPE:-}" = "ERR" ] || [ -z "${TYPE:-}" ]; then
  echo "STATE=unknown"
  echo "REASON=后台接口没返回；先看 token 是否过期（JWT exp）"
else
  echo "STATE=pending"
fi
exit 0
