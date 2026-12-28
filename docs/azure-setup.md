# Putting Simgentic 0.5 on Azure

Written by Kai with the team, Dec 28, 2026. Every step here is yours to run, with the Azure CLI signed in to your account. Nothing has been created on Azure yet. The resources cost money for as long as they exist (prices: check the App Service and Storage pricing pages in a browser; our research couldn't read them).

What you get: one Linux App Service (Node 24 LTS) that serves the game, the public pages, accounts and WebIDs; one Storage account (Table Storage) for accounts and offices; one Key Vault for secrets. Template: `infra/main.bicep` (it compiles and lints clean with Bicep 0.50).

## Choices (defaults in brackets)

- Region: **West US 3** (Phoenix). Change `location` if you want another.
- Plan: **B1**. F1 is free but sleeps after 20 minutes without visitors and has 60 CPU minutes a day.
- Sign-in: email and password now; passkeys later.
- Email: off at first (links go to the app's log). Turning it on is step 8.

## 1. Sign in and make a resource group

```
az login
az group create --name simgentic-rg --location westus3
```

## 2. Create the resources

```
az deployment group create --resource-group simgentic-rg --template-file infra/main.bicep \
  --parameters deployerObjectId=$(az ad signed-in-user show --query id -o tsv)
```

The output shows `siteUrl`, `appName` and `vaultName`. Keep them. Add `--parameters sku=F1` to try it free.

## 3. Set the email pepper (once, before anyone signs up)

The pepper is mixed into every email lookup. Set it once and never change it, or sign-in by email stops working.

```
az keyvault secret set --vault-name <vaultName> --name email-pepper --value "$(openssl rand -base64 48)"
az webapp restart --resource-group simgentic-rg --name <appName>
```

Until this secret exists, the app refuses to start and says which setting it can't read.

## 4. Upload the site

```
bash scripts/make-deploy-zip.sh
az webapp deploy --resource-group simgentic-rg --name <appName> --src-path dist/simgentic-deploy.zip --type zip
```

The zip already holds the server's packages, so App Service runs it as is (`node server/server.mjs`).

## 5. Check it

- Open `<siteUrl>/healthz`: it should say `{"ok":true}`.
- Open `<siteUrl>`: the front page. Sign up with your handle.
- Open `<siteUrl>/id/<your handle>` in the browser (your profile) and with `curl <siteUrl>/id/<your handle>` (your WebID document in Turtle).
- Before you invite anyone, run the uniqueness test once against real Table Storage (it makes its own tables and deletes them):
  ```
  TABLES_CONNECTION_STRING="$(az keyvault secret show --vault-name <vaultName> --name tables-connection-string --query value -o tsv)" node tests/server.mjs --real
  ```
- Check that rate limits see each visitor's own address: `az webapp log tail` with `ACCESS_LOG=1` set for a minute. Azure documents the `client-ip` header as set by App Service; if you later put Front Door in front, tell Kai, because every visitor would then share one limit.

## 6. Let your account use the server's platform keys (optional)

Your account page shows your account number (`a_…`). Only account numbers in `RELAY_ACCOUNTS` can use keys kept on the server, so a stranger who signs up can't spend your money.

```
az keyvault secret set --vault-name <vaultName> --name anthropic-api-key --value "<your Anthropic API key>"
az webapp config appsettings set --resource-group simgentic-rg --name <appName> --settings \
  RELAY_ACCOUNTS=<your account number> ANTHROPIC_MODEL=claude-opus-5-6 \
  "ANTHROPIC_API_KEY=@Microsoft.KeyVault(VaultName=<vaultName>;SecretName=anthropic-api-key)"
```

Other platforms work the same way with the 0.4 relay's settings (`OPENAI_API_KEY` + `OPENAI_MODEL`, `XAI_API_KEY` + `XAI_MODEL`, `GEMINI_API_KEY` + `GEMINI_MODEL`). Put each key in the vault and point the setting at it. Each listed account gets up to 200 asks a day.

## 7. Settings the server reads

| Setting | What it does | Default |
| --- | --- | --- |
| PUBLIC_ORIGIN | The site's address; every WebID uses it | set by the template |
| TABLES_CONNECTION_STRING | Table Storage (from the vault) | set by the template |
| EMAIL_PEPPER | Secret mixed into email lookups; 32+ characters; never change | step 3 |
| TRUST_PROXY | `azure` reads the visitor's address from `client-ip` | `azure` |
| RELAY_ACCOUNTS | Account numbers that may use the server's keys | empty |
| MAIL_MODE, MAIL_FROM, ACS_CONNECTION_STRING | Email (step 8) | `log` |
| MAIL_LOG_LINKS | `1` writes verify and reset links to the log while email is off; only you can read the log | off |
| MAIL_PER_HOUR | Emails the whole site may send in an hour | 50 |
| SESSION_DAYS | How long a sign-in lasts | 30 |
| OFFICE_MAX_DOCS, OFFICE_MAX_CHARS | Size of one office | 5,000 documents, 20 million characters |
| ACCESS_LOG | `1` logs each request's method, path, status and time | off |

## 8. Email (verify and reset links)

Needs an Azure Communication Services resource and an Email Communication Services resource with a domain linked to it. An Azure managed domain sends only 10 emails an hour for the whole subscription and can't be raised, so use your own domain before you open sign-ups to the public. Then:

```
az keyvault secret set --vault-name <vaultName> --name acs-connection-string --value "<connection string>"
az webapp config appsettings set --resource-group simgentic-rg --name <appName> --settings \
  MAIL_MODE=acs MAIL_FROM=DoNotReply@<your domain> \
  "ACS_CONNECTION_STRING=@Microsoft.KeyVault(VaultName=<vaultName>;SecretName=acs-connection-string)"
```

## Removing everything

```
az group delete --name simgentic-rg
```

This deletes every account and office stored there. The Key Vault stays recoverable for 30 days.

## Known limits

- Rate limits are counted in the app's memory, which is right for one instance. Scaling out needs a shared counter.
- Expired sessions are removed when someone uses them; unused email links stay in the table until a clean-up job is added.
- Azurite (the local emulator) passed every test, but it isn't Azure: step 5's real test is the proof.
