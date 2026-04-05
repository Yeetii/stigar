using './main.bicep'

param name = 'trailscope-prod'
param location = 'westeurope'
param sku = 'Free'
param publicNetworkAccess = 'Enabled'
param allowConfigFileUpdates = false
param tags = {
  application: 'trailscope'
  environment: 'production'
  managedBy: 'github-actions'
}
