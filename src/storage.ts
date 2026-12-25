import { DefaultAzureCredential } from '@azure/identity';
import { BlobServiceClient } from '@azure/storage-blob';

/** Prefix of the settings that say where the photos are; the trigger's binding reads the same ones. */
export const CONNECTION = 'PhotosStorage';

/**
 * In Azure the function signs in with its managed identity and there is no key: the settings hold only the account's
 * address (`PhotosStorage__blobServiceUri`). Locally `PhotosStorage` is Azurite's connection string.
 */
export function connect(env: NodeJS.ProcessEnv): BlobServiceClient {
  const connectionString = env[CONNECTION];
  if (connectionString) {
    return BlobServiceClient.fromConnectionString(connectionString);
  }
  const uri = env[`${CONNECTION}__blobServiceUri`];
  if (!uri) {
    throw new Error(`Set ${CONNECTION} or ${CONNECTION}__blobServiceUri`);
  }
  return new BlobServiceClient(uri, new DefaultAzureCredential());
}
