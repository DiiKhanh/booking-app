# Auth token storage differs per client platform

Web stores access tokens in HttpOnly cookies (`withCredentials`), so no JS can read them; Mobile has no cookie jar and stores tokens in `expo-secure-store` (keychain-backed), sending Bearer headers. One shared token strategy would either expose web tokens to XSS (localStorage) or force mobile into a worse approximation of cookies; both refresh flows hit the same backend rotation endpoint, so the difference is confined to transport.
