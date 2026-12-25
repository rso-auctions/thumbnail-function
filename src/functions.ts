import { app } from '@azure/functions';
import { CONNECTION, connect } from './storage.ts';
import { createThumbnails } from './thumbnails.ts';

const ORIGINALS = 'photos';
const VERSIONS = 'photo-versions';

const storage = connect(process.env);
const containers = {
  originals: storage.getContainerClient(ORIGINALS),
  versions: storage.getContainerClient(VERSIONS),
};

// Azurite sends no events, so locally the host looks for new blobs itself. In Azure an event starts the function right
// after the upload; the Flex Consumption plan supports nothing else.
const scan = process.env['PHOTOS_TRIGGER'] === 'scan';

if (scan) {
  // In Azure the containers are part of the infrastructure.
  app.hook.appStart(async () => {
    await containers.originals.createIfNotExists();
    await containers.versions.createIfNotExists();
  });
}

app.storageBlob('createThumbnails', {
  path: `${ORIGINALS}/{name}`,
  connection: CONNECTION,
  source: scan ? 'LogsAndContainerScan' : 'EventGrid',
  handler: async (blob, context) => {
    const name = String(context.triggerMetadata?.['name']);
    await createThumbnails(name, blob as Buffer, containers, context);
  },
});
