# Running behind a reverse proxy

Dues listens on plain HTTP (`127.0.0.1:8790` by default) and expects a
reverse proxy in front of it for TLS. The proxy also has to tell Dues who
the client is: sign-in, setup, invite and share links are rate limited per
client address, and every connection that reaches Dues comes from the
proxy. Get this wrong and either everyone behind the proxy shares one
limit (six wrong passwords a minute lock everybody out), or a client can
claim a fresh address on every request and guess passwords without limit.

## How Dues finds the client

Dues believes a header only on a connection from a trusted proxy:
loopback always, plus whatever `DUES_TRUSTED_PROXIES` lists. From anyone
else, the client is the connection's own address and headers are ignored.

By default the header is `X-Forwarded-For`. Each proxy appends the address
it received the request from, after whatever the client wrote there, so
Dues reads the list from the right and takes the first address that is not
a trusted proxy. What a client puts in the header itself stays on the left
and is never reached.

`X-Real-IP` and `CF-Connecting-IP` hold a single address. Dues reads them
only when `DUES_CLIENT_IP_HEADER` names them, because they are safe only
when the proxy overwrites them: Caddy and cloudflared, for example, pass a
client's own `X-Real-IP` through unchanged.

| Variable                | Default           | Purpose                                                                                                                                                                                            |
| ----------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DUES_TRUSTED_PROXIES`  | (loopback)        | Comma-separated addresses or CIDRs of proxies allowed to name the client, e.g. the Docker bridge `172.17.0.1`. Loopback is always trusted. The server refuses to start on an entry it cannot read. |
| `DUES_CLIENT_IP_HEADER` | `x-forwarded-for` | Where a trusted proxy names the client: `x-forwarded-for` (read from the right, past trusted proxies), `x-real-ip` or `cf-connecting-ip` (one address the proxy must overwrite).                   |
| `DUES_BASE_URL`         |                   | The public `https://` address. Cookies, passkeys and same-origin checks use it.                                                                                                                    |
| `DUES_GEO_HEADERS`      | (off)             | `cloudflare` to take device locations from `CF-IPCountry`/`CF-IPCity`; only when every request comes through Cloudflare.                                                                           |

Keep Dues itself reachable only through the proxy: bind it to loopback
(`DUES_HOST=127.0.0.1`, the default) or, in Docker, publish the port on
`127.0.0.1` only, as `compose.yaml` does.

## nginx

[`deploy/nginx.conf.example`](../deploy/nginx.conf.example) is a complete
server block. The part that matters here:

```nginx
location / {
    proxy_pass http://127.0.0.1:8790;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    # The address nginx was reached from, replacing what the client sent.
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto https;
}
```

If nginx itself sits behind another proxy or a CDN, let its `realip`
module restore the visitor's address first (`set_real_ip_from` with the
outer proxy's ranges, `real_ip_header`), so `$remote_addr` is the visitor
and not the outer proxy.

## Caddy

[`deploy/Caddyfile.example`](../deploy/Caddyfile.example):

```caddy
dues.example.com {
	request_body {
		max_size 40MB
	}
	reverse_proxy 127.0.0.1:8790
}
```

Caddy sets `X-Forwarded-For` on its own and replaces what a client sent
unless you configured that client as one of Caddy's `trusted_proxies`.
Nothing to add on the Dues side.

## Docker

With `compose.yaml`, everything that reaches the published port comes
into the container from the bridge gateway, not loopback: the proxy on the
host, and also a browser on the server opening `http://localhost:8790`.
`DUES_TRUSTED_PROXIES` defaults to `172.16.0.0/12` there, Docker's default
range for bridge networks, so the quick start works without settings and a
proxy on the host can name the client. A request straight to
`localhost:8790` counts as the gateway, which is right: the port is
published on `127.0.0.1` only, so it can come only from the server itself.

That range also covers every other container on the host's bridge
networks. Once Dues runs behind your proxy, narrow it to the one address
the proxy comes from:

```sh
# The gateway of the compose project's network (dues_default for a
# checkout in ./dues):
docker network inspect dues_default \
  --format '{{(index .IPAM.Config 0).Gateway}}'
# e.g. 172.18.0.1; then, in .env next to compose.yaml:
DUES_TRUSTED_PROXIES=172.18.0.1
```

A proxy running as another container on the same network comes from its
own address instead: list that one.

## Cloudflare Tunnel

`cloudflared` connects out to Cloudflare, so nothing but the tunnel can
reach Dues, and Cloudflare sets `CF-Connecting-IP` to the visitor's address
on every request, overwriting anything the visitor sent. Read that:

```yaml
# /etc/cloudflared/config.yml
tunnel: <tunnel id>
credentials-file: /etc/cloudflared/<tunnel id>.json
ingress:
  - hostname: dues.example.com
    service: http://127.0.0.1:8790
  - service: http_status:404
```

```sh
DUES_BASE_URL=https://dues.example.com
DUES_CLIENT_IP_HEADER=cf-connecting-ip
# Only if cloudflared runs in another container, e.g. on a compose network:
# DUES_TRUSTED_PROXIES=172.16.0.0/12
```

Use `cf-connecting-ip` only when Cloudflare is the sole way in. If Dues
were also reachable from a trusted address some other way, a client there
could set the header to anything.

## Checking it

Sign in from a phone on mobile data and open **Settings → Security**:
"Where you're signed in" lists each session with the address it came
from. It should be the phone's public address, not the proxy's, loopback
or the Docker gateway. If it shows the proxy, the proxy is not sending the
header Dues reads. The server log says so once when it can tell a request
was relayed (a public host name, a forwarding header, HTTP/1.0):
`a trusted proxy sent no client address header`. nginx with nothing but
`proxy_pass` speaks HTTP/1.0 to Dues, which gives it away; with
`proxy_http_version 1.1` and no `Host` or forwarding headers it looks
like a request made on the server itself and nothing is logged, so set
the headers shown above.
