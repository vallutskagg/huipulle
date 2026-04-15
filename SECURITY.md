# Security Policy

## Supported Versions

This project is actively developed on the `main` branch.

## Reporting a Vulnerability

Please do not open public issues for security vulnerabilities.
Report them privately to the repository maintainer and include:

1. A short summary of the issue
2. Steps to reproduce
3. Potential impact
4. Suggested fix (if available)

## API and Secret Handling

1. Do not commit private keys, access tokens, or service-account credentials.
2. Keep local secrets in `.env.local` (ignored by git).
3. Commit only `.env.example` with placeholder values.
4. Treat `EXPO_PUBLIC_*` values as public client configuration.
5. Keep privileged operations on a secure backend.
