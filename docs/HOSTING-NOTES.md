# Hosting notes — Street Classics

Measured on 2026-12-23 against the deployed origin
`https://jjordanjr74-dot.github.io/asphalt-legends-arcade/`:

```
$ curl -sI https://jjordanjr74-dot.github.io/asphalt-legends-arcade/
HTTP/1.1 200 OK
Server: GitHub.com
Content-Type: text/html; charset=utf-8
Access-Control-Allow-Origin: *
Strict-Transport-Security: max-age=31556952
Cache-Control: max-age=600
```

```
$ curl -sI https://jjordanjr74-dot.github.io/asphalt-legends-arcade/ \
  | grep -ic 'content-security-policy|x-frame-options|x-content-type-options|permissions-policy'
0
```

## 1. GitHub Pages ignores `_headers` completely

`_headers` is a **Cloudflare Pages** convention. GitHub Pages serves static files
and has no header-rule mechanism: the file is fetched as an ordinary text asset if
anything asks for it, and nothing in it is applied to a response. That is why the
curl above returns **0** of `Content-Security-Policy`, `X-Frame-Options`,
`X-Content-Type-Options` and `Permissions-Policy` even though all four are written
in the repo. The `Strict-Transport-Security` header that does arrive
(`max-age=31556952`) is GitHub's own, not the `max-age=31536000; includeSubDomains;
preload` line in `_headers`.

On the host that actually serves the game, the security posture written in
`_headers` is decorative.

## 2. So the CSP is delivered as a meta tag

`index.html` carries the policy that really runs:

```html
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self'; form-action 'self'; object-src 'none'; base-uri 'self'" />
```

It sits in `<head>` before any script or style so it governs the whole document.
The only third-party origins in it are the Google Fonts stylesheet and font host;
`cdnjs.cloudflare.com` was dropped because nothing in the page has ever referenced
it, and `buy.stripe.com` was dropped from `connect-src` because checkout is a
top-level navigation, not a `fetch()`.

Rules that keep it honest:

- Change **both** `_headers` and the meta tag in the same commit. The meta tag is
  the one that is enforced; `_headers` is the one that would be enforced if the
  site ever moved to Cloudflare Pages.
- A meta-tag CSP cannot carry `frame-ancestors`, `report-to`/`report-uri` or
  `sandbox`. Those stay in `_headers` for a future host, and their absence on
  GitHub Pages means **this page can be framed by anyone**. Do not treat
  `X-Frame-Options: DENY` as if it were live.
- `'unsafe-inline'` is required by the page as it stands: `<style>` blocks and
  inline `onclick=` handlers are load-bearing. Tightening it means moving the
  handlers to `addEventListener` first, which is a real refactor, not a header edit.

## 3. `_headers` syntax

`_headers` accepts `#` comments. C-style `/* ... */` blocks are **not** valid
there: Cloudflare's parser expects a path pattern line followed by indented
`Name: value` lines, so an indented line with no colon is a broken rule and the
block's fate is parser-dependent (it can be dropped silently). The file was
rewritten with `#` comments only.

## 4. What this means in practice

| Protection | Delivered on GitHub Pages | Where it comes from |
|---|---|---|
| `Content-Security-Policy` | yes | `<meta http-equiv>` in `index.html` |
| `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS | **no** | `_headers` — inert on this host |
| HTTPS | yes | GitHub Pages |

If framing protection, `nosniff` or a real `report-uri` ever matter, the site has
to move to a host that serves headers (Cloudflare Pages is the one `_headers` was
written for, and it will apply the file as-is).
