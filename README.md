# AUTONOMIQ — isolated preview

This repository is a preview copy of the `feature/auth-recovery-test` branch from the main AUTONOMIQ repository.

## Safety boundaries
- This is a static GitHub Pages preview only.
- No Supabase migrations or Edge Functions are deployed from this repository.
- Do not add service-role keys, Resend keys, Gemini keys, passwords, or other secrets.
- The frontend is configured for the AUTONOMIQ-TEST Supabase project, never production.
- Do not use real customer data.

## Publish the preview
In this repository, open **Settings → Pages**. Select **Deploy from a branch**, choose `main` and folder `/ (root)`, then save. This affects only this preview repository.

The expected URL is `https://ikerato.github.io/Autonomiq-preview/`.

## Source
Copied from `ikerato/Autonomiq`, branch `feature/auth-recovery-test`.
