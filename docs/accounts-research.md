# Simgentic 0.5 research: accounts, WebIDs and Azure (Ines)

Researched Dec 28, 2026 for Ada's plan (`docs/accounts-plan.md`, `docs/accounts-api.md`). Sources are official only: W3C / Solid community group reports, learn.microsoft.com, azure.microsoft.com, the Azure organisation's own GitHub docs, OWASP, NIST and nodejs.org. Every claim has its link. Where a page didn't say something, this doc says so; nothing here is guessed. A few points were also checked by running code on this machine (Node v22.24.0, 4 cores). Those are marked **measured here**.

Several pages were served to me as stored copies. Each section gives the page's own "last updated" date where it showed one.

---

## 1. WebID profiles

### W3C WebID 1.0

Source: https://w3c.github.io/WebID/spec/identity ("Draft Community Group Report", no date on the page)

- **Status.** "This specification was published by the WebID Community Group. It is not a W3C Standard nor is it on the W3C Standards Track."
- **Formats.** "The Server MUST offer at least one RDF representation for a WebID Document." and "The Server SHOULD offer [TURTLE] as one of the representations for a WebID Document." Also: "This specification does not mandate support for any specific format." So Turtle is a SHOULD, not a MUST, and JSON-LD is allowed as an extra RDF format. The spec doesn't call Turtle "the default" for content negotiation. Serving Turtle when the `Accept` header doesn't ask for something else is our own choice. It fits the SHOULD.
- **`#me`.** "if a user Bob controls https://bob.example.org/profile, then his WebID can be https://bob.example.org/profile#me." On 303 redirects versus hash IRIs: "There are two solutions that meet our requirements … 303 redirects and hash IRIs." and "All examples in this specification will use such hash IRIs." Our `https://<site>/id/<handle>#me` follows the hash style.
- **Required triples.** "A WebID Document MUST qualify the described Agent as the document's foaf:primaryTopic." and "a WebID Document SHOULD also qualify the described Agent as having type foaf:Agent." `foaf:PersonalProfileDocument` and `foaf:Person` appear in the spec's example but aren't stated as requirements.
- **Spec example (section 7.4), quoted:**
  ```turtle
  @prefix foaf: <http://xmlns.com/foaf/0.1/> .
  <> a foaf:PersonalProfileDocument ;
    foaf:maker <#me> ;
    foaf:primaryTopic <#me> .
  <#me> a foaf:Person ;
    foaf:name "Bob" ;
    foaf:knows <https://example.edu/p/Alice#MSc> ;
    foaf:img <https://bob.example.org/picture.jpg> .
  ```

**Minimal profile for Simgentic.** This is the spec example above with the optional `foaf:knows` and `foaf:img` lines removed. `foaf:Agent` is added because of the SHOULD quoted above. It's served at `https://<site>/id/pena`:

```turtle
@prefix foaf: <http://xmlns.com/foaf/0.1/> .
<> a foaf:PersonalProfileDocument ;
  foaf:maker <#me> ;
  foaf:primaryTopic <#me> .
<#me> a foaf:Person, foaf:Agent ;
  foaf:name "Mr. Pena" .
```

The MUST (`foaf:primaryTopic <#me>`) and the SHOULD (type `foaf:Agent`) are both met.

### Solid WebID Profile

Source: https://solid.github.io/webid-profile ("Draft Community Group Report", Version 1.0.0, 28 January 2026; not a W3C Standard)

- **Formats.** This spec speaks to readers. A reader "MUST make an HTTP `GET` request" with `Accept` for `text/turtle` or `application/ld+json`. Serving both, as the plan does, lets Solid apps read our profiles.
- **Data model (section 3.1).** `rdf:type foaf:Agent` (exactly one). `pim:preferencesFile` (section 4: a profile "MUST have exactly one triple" for it). `ldp:inbox` (0 or 1). `pim:storage`, `rdfs:seeAlso` and `foaf:isPrimaryTopicOf` (0 or more). `foaf:primaryTopic` and `foaf:PersonalProfileDocument` aren't in this spec.
- **`solid:oidcIssuer`.** Covered in section 5. It "denotes a Solid OIDC Identity Provider capable of authenticating the WebID owner", and apps use it "to initiate the login process". The page doesn't literally say it's *only* for Solid-OIDC. Since it names a login provider, we should leave it out until we actually run a Solid-OIDC provider.
- **What this means for us.** We meet WebID 1.0. We aren't a full Solid profile: there's no preferences file, storage or inbox. The pages should say "WebID", not "Solid profile".
- **Not found.** I didn't find an official predicate for "this agent acts on behalf of that person" for the agents' WebIDs. If Ada wants that link in the data, it needs its own research. I didn't guess one.

---

## 2. Azure App Service (Linux, Node)

**Node versions.**
- https://learn.microsoft.com/en-us/azure/app-service/configure-language-nodejs (last updated 2025-09-08). This page doesn't list versions. It says to run `az webapp list-runtimes --os linux | grep NODE`, and its example sets `--linux-fx-version "NODE|24-lts"`. "You should set the Node.js version in your project's package.json."
- https://learn.microsoft.com/en-us/azure/app-service/quickstart-nodejs (last updated 2026-10-19): "**Node 24 LTS** is recommended." The CLI example on the same page uses `--runtime "NODE:26"`.
- https://nodejs.org/en/about/previous-releases: v26, v24 and v22 are all listed as "LTS"; v20 is "EOL". "Production applications should only use *Active LTS* or *Maintenance LTS* releases." The table doesn't say which LTS phase each version is in.
- Unconfirmed: I couldn't confirm from an official Microsoft page that `NODE|22-lts` is still offered for new apps today. Only a third-party Terraform issue says so. Running `az webapp list-runtimes --os linux` is the real check.
- **Recommendation.** Target Node 24 LTS on App Service, as Microsoft recommends, and keep the code working on 22. Our local tests run on v22.24.0.

**Port.** Same Node page: "App Service sets the environment variable `PORT` in the Node.js container … your app should listen to the port specified in the `process.env.PORT` variable."
- `WEBSITES_PORT` is only for custom containers, per https://learn.microsoft.com/en-us/azure/app-service/reference-app-settings (last updated 2026-02-26): "For a custom container, the custom port number … This setting isn't injected into the container as an environment variable." We don't need it.

**Startup.** Same Node page:
- "With Node.js versions after Node 14 LTS, the container doesn't automatically start your app with PM2." To run with PM2, use `pm2 start <file> --no-daemon`.
- Set a startup command with `az webapp config set … --startup-file "<command>"`.
- The page's table lists PM2 as "Recommended. Production or staging use." and `npm start` as "Development use only".
- **Recommendation.** Set an explicit startup command, for example `node server/index.mjs` or `pm2 start server/index.mjs --no-daemon`.

**HTTPS.**
- https://learn.microsoft.com/en-us/azure/app-service/configure-language-nodejs: "TLS/SSL termination occurs at the network load balancers, so all HTTPS requests reach your app as unencrypted HTTP requests. If your app logic needs to check whether the user requests are encrypted, inspect the `X-Forwarded-Proto` header."
- https://learn.microsoft.com/en-us/azure/app-service/overview-security (last updated 2026-12-15): "HTTPS-only redirect isn't on by default, so enable it explicitly". Also "TLS 1.2 (default minimum)".
- https://learn.microsoft.com/en-us/azure/app-service/configure-common (last updated 2026-12-11): "**HTTPS Only**: Enable if you want to redirect all HTTP traffic to HTTPS."

**Always On.**
- https://learn.microsoft.com/en-us/azure/app-service/configure-common: "When **Always On** is turned off (default), the app is unloaded after 20 minutes without any incoming requests." When it's on, "the front-end load balancer sends a `GET` request to the application root every five minutes".
- https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/azure-subscription-service-limits: in the App Service limits table, the Always On row is ticked for Basic, Standard, Premium and Isolated, and blank for Free and Shared. So **B1 has it and F1 doesn't**, as the plan says.
- Same page: Free gets "CPU time (day) 60 minutes", "Custom domains per app 0 (azurewebsites.net subdomain only)", and storage of 1 GB. Basic gets 10 GB.
- https://azure.microsoft.com/en-us/pricing/details/app-service/linux/: F1 has "No SLA; not supported for production". B1 has 1 core and 1.75 GB RAM. Also: "Free and shared service plans do not support SSL" for custom domains.

**Client IP address.** This is the weakest-documented point.
- No learn.microsoft.com page I found documents how App Service sets `X-Forwarded-For`. That includes whether a client-sent value is kept, overwritten or appended to.
- The Azure organisation's own GitHub docs, https://github.com/Azure/app-service-linux-docs/blob/master/Things_You_Should_Know/headers.md, say: "The client-ip header is added on the Front End role as part of routing." and "App Service will overwrite any existing header so they cannot be spoofed for a different IP address."
- A Microsoft employee repeats this at https://learn.microsoft.com/en-us/answers/questions/819540/documentation-on-x-client-ip-http-header (JeffM-MSFT, 2022-10-25).
- That thread and https://learn.microsoft.com/en-us/answers/questions/6109120/secure-forwarded-header-configuration-for-asp-net both say `X-Client-IP` and `X-Client-Port` have no official documentation. Their behaviour toward client-sent values is not documented. One user comment shows the value can include a port, for example `203.0.113.157:63546`.
- **Recommendation.** Rate-limit on the `client-ip` header, which is documented as overwritten. Strip any `:port` from it. Fall back to the socket address. Never trust the leftmost entry of `X-Forwarded-For`. Kai should check on the real app which headers arrive before launch.

**Zip deploy.** https://learn.microsoft.com/en-us/azure/app-service/deploy-zip (last updated 2026-12-12):
- `az webapp deploy --resource-group <group-name> --name <app-name> --src-path <zip-package-path>`
- "By default, the deployment engine assumes that a ZIP package is ready to run as-is and doesn't run any build automation." To turn it on: `az webapp config appsettings set … --settings SCM_DO_BUILD_DURING_DEPLOYMENT=true`.
- The package size limit is 2,048 MB.
- The Node page says the build runs `npm install --production`, but its build-customising section says `npm install` "without any flags". The page contradicts itself here.
- **Recommendation.** Either set `SCM_DO_BUILD_DURING_DEPLOYMENT=true` and keep dev dependencies out of what the server needs, or ship `node_modules` inside the zip.

**Key Vault references.** https://learn.microsoft.com/en-us/azure/app-service/app-service-key-vault-references (last updated 2026-12-17):
- Syntax: `@Microsoft.KeyVault(SecretUri=https://myvault.vault.azure.net/secrets/mysecret)` or `@Microsoft.KeyVault(VaultName=myvault;SecretName=mysecret)`.
- Access: the app needs a managed identity with the **Key Vault Secrets User** role (Azure RBAC) or the **Get** secrets permission.
- Refresh: "App Service caches the values of the Key Vault references and refetches them every 24 hours". Any configuration change restarts the app and refetches at once.

---

## 3. Azure Table Storage

**Entity group transactions.** https://learn.microsoft.com/en-us/rest/api/storageservices/performing-entity-group-transactions (last updated 2023-06-27):
- "All entities subject to operations as part of the transaction must have the same `PartitionKey` value."
- "An entity can appear only once in the transaction, and only one operation may be performed against it."
- "The transaction can include at most 100 entities, and its total payload may be no more than 4 MiB in size."
- "all operations in the change set either succeed or fail." "If an operation fails, all preceding operations in the batch are rolled back."
- The batch itself returns 202. The failed operation's response carries the error status plus "the index of that operation".
- So the plan's three-row sign-up batch in one partition is atomic, as Ada wrote.

**Error codes.** https://learn.microsoft.com/en-us/rest/api/storageservices/table-service-error-codes:
- `EntityAlreadyExists`: Conflict (409), "The specified entity already exists."
- `InvalidDuplicateRow`: 400, the same row twice in one batch.
- `EntityTooLarge`: 400.
- `PropertyValueTooLarge`: 400.
- `TooManyProperties`: 400.
- `UpdateConditionNotSatisfied`: 412.

**Data model limits.** https://learn.microsoft.com/en-us/rest/api/storageservices/understanding-the-table-service-data-model (last updated 2023-06-27):
- **Forbidden in PartitionKey and RowKey:** "/", "\", "#", "?", control characters U+0000 to U+001F (tab, linefeed and carriage return included), and U+007F to U+009F. Each key can be "up to 1024 characters".
- **Entity size:** "An entity can have up to 255 properties, including 3 system properties … up to 252 custom properties." "The combined size of all data in an entity's properties cannot exceed 1 MiB."
- **Strings:** "`Edm.String` … String values may be up to 64 KiB in size. Note that the maximum number of characters supported is about 32 K or less." **Binary:** `Edm.Binary` is "An array of bytes up to 64 KiB in size."
- **Property names:** up to 255 characters, should follow C# identifier rules, and "no longer supports including the dash (-) character in property names."

**Throughput.** https://learn.microsoft.com/en-us/azure/storage/tables/table-storage-design:
- "Target throughput for a single table partition (1 KiB-entities) | Up to 2,000 entities per second."
- Our `ids` table puts every sign-up in one partition. That's fine at our size, but it's the cap to know about.

**@azure/data-tables.** https://learn.microsoft.com/en-us/javascript/api/overview/azure/data-tables-readme?view=azure-node-latest (version 13.3.2, last updated 2025-11-14):
- Install with `npm install @azure/data-tables`. It supports "LTS versions of Node.js".
- "The easiest way to connect to Azurite from your application is to configure a connection string that references the shortcut `UseDevelopmentStorage=true`." "Using this shortcut, the Azure Tables Client SDK would setup the default connection string and `allowInsecureConnection` in the client options."
- Without the shortcut, "`allowInsecureConnection` will need to be set manually in case Azurite runs in an `http` endpoint."
- Errors "correspond to the same HTTP status codes returned for REST API requests".

**`createEntity` and `submitTransaction`.** https://learn.microsoft.com/en-us/javascript/api/@azure/data-tables/tableclient?view=azure-node-latest:
- `createEntity(entity)` means "Insert entity in the table".
- `submitTransaction(actions)` takes `[["create", entity], …]` or `new TableTransaction().createEntity(…)` then `.actions`.
- **Not documented** on that page, the TableTransaction page or the package's type file: the exact error object thrown when a transaction fails. That includes its `statusCode`, its `code`, and whether the failing index is exposed. I won't guess. Our code should treat a failed sign-up batch as "taken" when the error carries status 409 or code `EntityAlreadyExists`, and Kai's tests should pin down the real shape against both Azurite and the real service.

**Azurite.** https://github.com/Azure/Azurite and https://learn.microsoft.com/en-us/azure/storage/common/storage-connect-azurite (last updated 2025-08-26):
- Install with `npm install -g azurite`. Run only the table service with `azurite-table -l <workspace>`. It listens on "10002 as the table service port". `--tableHost 127.0.0.1` keeps it local. `--inMemoryPersistence` keeps nothing on disk.
- Connection string: `UseDevelopmentStorage=true`, or the full form with `AccountName=devstoreaccount1` and `TableEndpoint=http://127.0.0.1:10002/devstoreaccount1`. The well-known key is on that Learn page.
- **Caution.** The Azurite README marks Table as "(preview)". It lists "Batch" as supported but "Batch Transaction" as not supported, which contradicts itself.
- **Caution.** Azurite issue https://github.com/Azure/Azurite/issues/1754 (closed, fix version not shown) reported batch error codes that differ from Azure's.
- So a pass on Azurite isn't proof for Azure. The uniqueness test should run once against a real storage account before launch.

---

## 4. Azure Communication Services Email

**Package and client.** https://learn.microsoft.com/en-us/javascript/api/overview/azure/communication-email-readme?view=azure-node-latest (version 1.1.0, last updated 2025-10-08):
- Install with `npm install @azure/communication-email`.
- Create the client with `new EmailClient(connectionString)`, where the connection string looks like `endpoint=https://<resource-name>.communication.azure.com/;accessKey=…`. Or use `new EmailClient(endpoint, new DefaultAzureCredential())`.
- "call the `beginSend` function … This will return a poller": `const poller = await client.beginSend(message); const response = await poller.pollUntilDone();`
- The message shape is `{ senderAddress, content: { subject, plainText, html? }, recipients: { to: [{ address, displayName }] } }`.
- The quickstart https://learn.microsoft.com/en-us/azure/communication-services/quickstarts/email/send-email?pivots=programming-language-javascript (last updated 2024-10-11) polls by hand with `poller.poll()` and `isDone()`, about every 10 seconds for up to about 180 seconds.
- That quickstart also mentions "3.1.0 and later". That doesn't match the 1.1.0 on the README page, and I couldn't settle which is right. Pin whatever version `npm` installs and test it.

**Resources needed.** Same README: "a Communication Service Resource, and an Email Communication Resource with an active Domain."
- https://learn.microsoft.com/en-us/azure/communication-services/quickstarts/email/connect-email-communication-resource says the domain must be linked to the Communication Services resource, and "You can only connect domains in the same geography."
- Total: three pieces. A Communication Services resource, an Email Communication Services resource, and a domain on it that is linked to the first resource.

**Azure managed domain.**
- https://learn.microsoft.com/en-us/azure/communication-services/concepts/email/email-domain-and-sender-authentication (last updated 2026-09-23): "send emails using mail from domains like `donotreply@xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx.azurecomm.net`". Also: "You can start with development by using the Azure Managed domain and switch to a custom domain when you're ready to launch."
- https://learn.microsoft.com/en-us/azure/communication-services/quickstarts/email/add-azure-managed-domains (last updated 2025-04-17): "There's no charge for provisioning email domains." Its cons: "Sender domain isn't personalized and can't be changed", "Very limited sending volume".

**Limits.** https://learn.microsoft.com/en-us/azure/communication-services/concepts/service-limits (last updated 2026-09-23):
- **Azure managed domain:** Send Email, per subscription, **5 per minute and 10 per hour**, with "Higher limits available: No".
- **Custom domain:** 30 per minute and 100 per hour, and these can be raised.
- 50 recipients per email, 10 MB per request.
- "Higher quotas are only available for verified custom domains, not Azure-managed domains."
- I didn't find per-email send prices on a page I could read. See section 6.

---

## 5. Password storage

**OWASP.** https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html:
- Algorithm order: Argon2id first, then scrypt "when the former is not available", then bcrypt for legacy systems, and PBKDF2 for FIPS.
- scrypt minimums, which give "a similar minimal level of defense":
  - "N=2^17 (128 MiB), r=8 (1024 bytes), p=1"
  - "N=2^16 (64 MiB), r=8 (1024 bytes), p=2"
  - "N=2^15 (32 MiB), r=8 (1024 bytes), p=3"
  - "N=2^14 (16 MiB), r=8 (1024 bytes), p=5"
  - "N=2^13 (8 MiB), r=8 (1024 bytes), p=10"
- The cheat sheet also warns that too high a work factor lets a flood of logins exhaust the server.

**NIST SP 800-63B-4.** https://pages.nist.gov/800-63-4/sp800-63b.html, section 3.1.1.2:
- "SHALL require passwords that are used as a single-factor authentication mechanism to be a minimum of 15 characters". Eight is allowed only when the password is part of multi-factor sign-in.
- "Verifiers and CSPs SHOULD permit a maximum password length of at least 64 characters."
- "SHALL NOT impose other composition rules".
- "verifiers SHALL compare the prospective secret against a blocklist" and "The entire password SHALL be subject to comparison, not substrings or words that might be contained therein."
- "SHALL NOT require subscribers to change passwords periodically."
- "SHOULD accept all printing ASCII … and the space character" and "SHOULD accept Unicode".
- Section 3.2.2 limits consecutive failed attempts "to no more than 100".

**Node `crypto.scrypt`.** https://beta.docs.nodejs.org/crypto/crypto-module-methods-and-properties:
- `cost` "Must be a power of two greater than one. Default: 16384."
- `blockSize` default 8, `parallelization` default 1.
- "maxmem: Memory upper bound. It is an error when (approximately) 128 * N * r > maxmem. Default: 32 * 1024 * 1024."
- `timingSafeEqual` compares the bytes "using a constant-time algorithm". The main nodejs.org crypto page came back cut short, so I used this mirror of the Node docs.

**Measured here (Node v22.24.0):**
- With the **default maxmem**, N=2^15, 2^16 and 2^17 (r=8) **all fail** with `ERR_CRYPTO_INVALID_SCRYPT_PARAMS … memory limit exceeded`. N=2^15 lands right on the 32 MiB line. Every setting above 2^14 must pass `maxmem`.
- Timings for one hash on this 4-core cloud machine. A B1 has 1 core and will be slower.

  | Setting | maxmem | Time per hash |
  | --- | --- | --- |
  | N=2^14, p=1 | default | about 35 ms |
  | N=2^15, p=1 | 64 MiB | about 73 ms |
  | N=2^15, r=8, p=3 | 64 MiB | about 196 ms |
  | N=2^16, r=8, p=2 | 128 MiB | about 275 ms |
  | N=2^17, r=8, p=1 | 256 MiB | about 300 ms |

---

## 6. Prices

**Not read.** Every price cell on the official pricing pages came back as a placeholder ("$-"):
- https://azure.microsoft.com/en-us/pricing/details/app-service/linux/ showed the placeholder, and the page metadata said "Pricing is not available in the selected region."
- https://azure.microsoft.com/en-us/pricing/details/storage/tables/ also showed "We charge $- per 10,000 transactions".
- The official Azure Retail Prices API, https://prices.azure.com/api/retail/prices (documented at https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices), is not reachable from this cloud.
- So I have **no B1, F1 or Table Storage figures for West US 3 or anywhere else**, and I won't quote remembered numbers.

What the pages did say:
- "Prices are estimates only and are not intended as actual price quotes." Prices vary by region, agreement, date and exchange rate.
- F1 is the Free tier: shared, 60 CPU minutes a day, 1 GB RAM, 1 GB storage, no SLA. B1 has 1 core, 1.75 GB RAM and 10 GB storage.
- For tables, "Any type of operation against the storage is counted as a transaction, including reads, writes, and deletes."
- "There's no charge for provisioning email domains" (ACS page above).

**To get real numbers.** Open the two pricing pages in a normal browser with region West US 3 and USD selected, or use the Azure pricing calculator. Kai or Mr. Pena can do that on a device.

---

## Changes to the plan

1. **Password minimum length: 10 → 15.** NIST 800-63B-4 says passwords used as the only factor "SHALL" be at least 15 characters (section 5). Ours are single-factor until passkeys in 0.6. Keep the 256 maximum, which meets the "at least 64" SHOULD.
2. **Password blocklist check.** NIST says the blocklist check uses the whole password, "not substrings or words that might be contained therein". The plan's "contains the handle or the email's name part" rule is a substring/composition-style rule. Ada and Kai should decide whether to keep it as an extra. It isn't required, and NIST discourages composition rules.
3. **scrypt parameters are below OWASP's minimum.** The plan uses N=2^15, r=8, p=1. OWASP pairs N=2^15 with p=3. Use **N=2^15, r=8, p=3** (32 MiB per hash, about 200 ms measured here) or **N=2^17, r=8, p=1** (128 MiB). On a 1.75 GB B1, the 32 MiB option is safer under a burst of sign-ins. Either one **must pass `maxmem`**: with Node's default, even the plan's current N=2^15 throws. Use `maxmem: 64 MiB` for N=2^15 or `256 MiB` for N=2^17. The stored `scrypt$N$r$p$…` format already allows a change later.
4. **Node version: 22 → 24 LTS on App Service.** Microsoft's quickstart recommends Node 24 LTS, and its config examples use `NODE|24-lts`. I couldn't confirm from an official page that 22-lts is still offered. Keep `"engines": { "node": ">=22" }` so local tests on 22 still count.
5. **Client IP for rate limits.** The plan doesn't name a header. Use App Service's `client-ip` header, which the Azure docs say is overwritten so it can't be spoofed. Strip any port. Fall back to the socket address. Don't use `X-Forwarded-For`, whose handling isn't documented. Use `X-Forwarded-Proto` to tell whether the request was HTTPS, for the Secure cookie and HSTS. TLS ends at Azure's front end.
6. **Turn on HTTPS Only.** It's off by default. Add it to Kai's Azure setup steps, along with Always On (B1) and an explicit startup command. `npm start` is "Development use only".
7. **Zip deploy doesn't run `npm install` by default.** Set `SCM_DO_BUILD_DURING_DEPLOYMENT=true` or ship `node_modules`.
8. **The 900 KB office document limit doesn't fit one Table entity as text.**
   - Strings are capped at 64 KiB, "about 32 K" characters, which means 2 bytes per character. An entity is capped at 1 MiB total.
   - By those two limits, about 450 to 500 K characters of string data is the most one entity can hold. That's my inference from the two quotes, not a stated formula.
   - Fix it one of two ways. Store the JSON as UTF-8 in `Edm.Binary` chunks of up to 64 KiB (16 chunks hold 1 MiB minus overhead). Or lower the document limit to about 400 KB.
9. **Office RowKey `collection|docId`.** Doc ids must not contain `/ \ # ?` or control characters, so encode or refuse them. Property names for split chunks must not contain `-`.
10. **Email limits on an Azure managed domain: 5 per minute and 10 per hour for the whole subscription,** and they can't be raised.
    - That's below the plan's "3 per hour per account" once more than a few people sign up.
    - Fine for testing. Launch needs a custom domain (30 per minute and 100 per hour, can be raised).
    - The server should handle 429 from ACS and keep the "links to the server log" fallback.
11. **WebID wording.** The spec makes Turtle a SHOULD, not a "default the spec asks for". Change that phrase in the plan. Add `foaf:Agent` and `foaf:PersonalProfileDocument` as in section 1. Don't call it a Solid profile, and leave out `solid:oidcIssuer`.
12. **Azurite isn't proof of Azure behaviour for batches.** Its Table service is preview, and its batch error codes have differed from Azure's. Run the uniqueness test once against a real storage account before launch.
