# Security

DJ Desk is designed for one owner, not for untrusted multi-tenant use. No publicly accessible registration is provided.

Report vulnerabilities privately to the maintainer using GitHub private vulnerability reporting if enabled. If unavailable, request a private contact channel without posting exploit details publicly. Include an affected version and reproduction steps using synthetic data. Do not send production credentials, real backups or customer data.

Run `npm run auth:setup` on your own machine to generate a 256-bit random owner token and independent HMAC signing secret. Store the token in a password manager and keep only its verifier and signing secret as Worker secrets. The SHA-256 verifier is only appropriate for a cryptographically generated token, not a human-chosen password. The legacy DJ_PASSWORD binding is supported for migration only. Rotate the signing secret if a session may have been compromised.

Login is limited to 8 attempts per source per fixed 10-minute window and 120 attempts per installation, including successful logins; a 429 response provides the remaining wait. The source bucket is a keyed digest that changes per window, and is excluded from backup and data routes. Old counters are deleted on the next login attempt. The aggregate cap can temporarily block the owner during an attack. Use HTTPS, enable an outer Cloudflare Access or WAF layer and restrict access to the application; do not rely on the application rate limiter alone. No external password breach lookup is made. For a public installation with real customer data, configure MFA at the outer access layer before deployment.

Do not deploy the local demo. It uses fictional data and a temporary randomly generated password; it listens on loopback only.

This policy describes existing controls and limitations, not a certification or guarantee. Report newly discovered issues responsibly.
