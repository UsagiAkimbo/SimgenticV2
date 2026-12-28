// Simgentic 0.5 on Azure: one Linux App Service (Node 24 LTS), one Storage
// account for Table Storage, one Key Vault for secrets. Creates nothing until
// you run it yourself (docs/azure-setup.md). Costs money while it exists.
//
//   az deployment group create -g <group> -f infra/main.bicep -p deployerObjectId=<your object id>

@description('Azure region. West US 3 is in Phoenix.')
param location string = 'westus3'

@description('App Service plan size. B1 keeps the site awake (Always On); F1 is free but sleeps after 20 minutes and has 60 CPU minutes a day.')
@allowed(['F1', 'B1', 'B2', 'B3', 'P0v3', 'P1v3'])
param sku string = 'B1'

@description('Name of the web app (also the start of its web address). Must be unique across Azure.')
@minLength(2)
@maxLength(40)
param appName string = 'simgentic-${uniqueString(resourceGroup().id)}'

@description('Your own Microsoft Entra object id (az ad signed-in-user show --query id -o tsv), so you can put secrets in the Key Vault.')
param deployerObjectId string

@description('Account numbers (a_...) that may use the server\'s platform keys, comma separated. Leave empty until you have signed up.')
param relayAccounts string = ''

@description('Claude model for the server relay, for example claude-opus-5-6. Leave empty to keep Claude off the server.')
param anthropicModel string = ''

var suffix = uniqueString(resourceGroup().id)
var storageName = take('sgdata${suffix}', 24)
var vaultName = take('sgkv${suffix}', 24)
// Built-in role ids (Microsoft Learn: Azure built-in roles).
var kvSecretsUser = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6')
var kvSecretsOfficer = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'b86a8fe4-44ce-4948-aee5-eccb2c155cd7')

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageName
  location: location
  sku: { name: 'Standard_LRS' }
  kind: 'StorageV2'
  properties: {
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    allowBlobPublicAccess: false
    publicNetworkAccess: 'Enabled'
  }
}

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: vaultName
  location: location
  properties: {
    tenantId: subscription().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 30
  }
}

// The storage connection string goes straight into the vault; it is never an output.
resource tablesSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: vault
  name: 'tables-connection-string'
  properties: {
    value: 'DefaultEndpointsProtocol=https;AccountName=${storage.name};AccountKey=${storage.listKeys().keys[0].value};EndpointSuffix=${environment().suffixes.storage}'
  }
}

resource plan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: '${appName}-plan'
  location: location
  sku: { name: sku }
  kind: 'linux'
  properties: { reserved: true }
}

resource app 'Microsoft.Web/sites@2023-12-01' = {
  name: appName
  location: location
  kind: 'app,linux'
  identity: { type: 'SystemAssigned' }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    clientAffinityEnabled: false
    siteConfig: {
      linuxFxVersion: 'NODE|24-lts'
      appCommandLine: 'node server/server.mjs'
      alwaysOn: sku != 'F1'
      ftpsState: 'Disabled'
      minTlsVersion: '1.2'
      http20Enabled: true
      healthCheckPath: '/healthz'
    }
  }
}

// The app reads secrets from the vault; you can write them.
resource appReadsSecrets 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(vault.id, app.id, 'secrets-user')
  scope: vault
  properties: { roleDefinitionId: kvSecretsUser, principalId: app.identity.principalId, principalType: 'ServicePrincipal' }
}
resource youWriteSecrets 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(vault.id, deployerObjectId, 'secrets-officer')
  scope: vault
  properties: { roleDefinitionId: kvSecretsOfficer, principalId: deployerObjectId, principalType: 'User' }
}

var kvRef = 'VaultName=${vault.name};SecretName='
resource settings 'Microsoft.Web/sites/config@2023-12-01' = {
  parent: app
  name: 'appsettings'
  dependsOn: [ appReadsSecrets, tablesSecret ]
  properties: {
    PUBLIC_ORIGIN: 'https://${app.properties.defaultHostName}'
    TRUST_PROXY: 'azure'
    TABLES_CONNECTION_STRING: '@Microsoft.KeyVault(${kvRef}tables-connection-string)'
    // Set once with az keyvault secret set (docs/azure-setup.md, step 3). Never change it.
    EMAIL_PEPPER: '@Microsoft.KeyVault(${kvRef}email-pepper)'
    MAIL_MODE: 'log'
    RELAY_ACCOUNTS: relayAccounts
    ANTHROPIC_MODEL: anthropicModel
    ANTHROPIC_API_KEY: empty(anthropicModel) ? '' : '@Microsoft.KeyVault(${kvRef}anthropic-api-key)'
    // The deploy zip already holds node_modules (scripts/make-deploy-zip.sh).
    SCM_DO_BUILD_DURING_DEPLOYMENT: 'false'
    WEBSITE_NODE_DEFAULT_VERSION: '~24'
  }
}

output siteUrl string = 'https://${app.properties.defaultHostName}'
output appName string = app.name
output vaultName string = vault.name
output storageName string = storage.name
