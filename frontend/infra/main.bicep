targetScope = 'resourceGroup'

@description('The name of the Azure Static Web App.')
param name string

@description('The Azure region for the Static Web App.')
param location string = resourceGroup().location

@allowed([
  'Free'
  'Standard'
])
@description('The pricing tier for the Static Web App.')
param sku string = 'Free'

@allowed([
  'Enabled'
  'Disabled'
])
@description('Whether pull request and branch preview environments are enabled.')
param stagingEnvironmentPolicy string = 'Disabled'

@allowed([
  ''
  'Enabled'
  'Disabled'
])
@description('Whether public network access is enabled for the Static Web App.')
param publicNetworkAccess string = 'Enabled'

@description('Whether Azure is allowed to write configuration changes back to the app resource.')
param allowConfigFileUpdates bool = false

@description('Optional repository metadata for the Static Web App resource.')
param repositoryUrl string = ''

@description('Optional repository branch metadata for the Static Web App resource.')
param branch string = ''

@description('Deployment provider metadata stored on the Static Web App resource.')
param provider string = 'None'

@description('Optional Static Web App build metadata.')
param buildProperties object = {
  appLocation: 'website'
  outputLocation: 'build'
  skipGithubActionWorkflowGeneration: true
}

@description('Tags applied to the Static Web App resource.')
param tags object = {
  application: 'trailscope'
  managedBy: 'bicep'
}

var staticSiteProperties = union(
  {
    allowConfigFileUpdates: allowConfigFileUpdates
    buildProperties: buildProperties
    provider: provider
    publicNetworkAccess: publicNetworkAccess
    stagingEnvironmentPolicy: stagingEnvironmentPolicy
  },
  empty(repositoryUrl)
    ? {}
    : {
        repositoryUrl: repositoryUrl
      },
  empty(branch)
    ? {}
    : {
        branch: branch
      }
)

resource staticSite 'Microsoft.Web/staticSites@2024-04-01' = {
  name: name
  location: location
  sku: {
    name: sku
    tier: sku
  }
  tags: tags
  properties: staticSiteProperties
}

output defaultHostname string = staticSite.properties.defaultHostname
output resourceId string = staticSite.id
output staticSiteName string = staticSite.name
