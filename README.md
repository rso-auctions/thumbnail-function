# thumbnail-function

Azure Function of the auction platform (course RSO 2026/27, FRI UL). It turns every uploaded photo of an item into the
two sizes that the web app shows.

> Status: runs in Azure (since 2026-12-26) and locally in Docker Compose.

## What it does

```
catalog-service ──▶ container photos            <tenant>/<item>/<photo>
                         │ new file
                         ▼
                    createThumbnails
                         │
                         ▼
catalog-service ◀── container photo-versions    <tenant>/<item>/<photo>/thumbnail   (400 px)
                                                <tenant>/<item>/<photo>/large       (1600 px)
```

1. A seller uploads a photo through [catalog-service](https://github.com/rso-auctions/catalog-service#photos), which
   stores the original in the private container `photos`.
2. The new file starts the function. It turns the image the way the phone was held, makes both sizes (by the longer
   side, never enlarged) and writes them as WebP.
3. catalog-service serves only these two. Until they exist, the web app shows a placeholder.

**Why a function and not a part of catalog-service.** Decoding a photo takes a lot of memory and processor for a
moment, then nothing for hours. In the service it would compete with requests and set its memory limit. A function
starts when a photo comes, runs in as many instances as there is work, and costs nothing in between.

**The place where a photo was taken stays private.** Phones write it into the file (EXIF). The new files have no
metadata, and the original has no public address.

## Behaviour worth knowing

- **Running twice is harmless.** An event can come more than once; the same files are written again.
- **A file that is no image** (or has over 60 megapixels) is skipped with a warning. Retrying would not help. The item
  then keeps the placeholder. Small faults, such as a missing end, are accepted, as browsers do.
- **Any other failure** (storage does not answer) makes the host try again, five times in all. After that it puts a
  message with the file's name into the queue `webjobs-blobtrigger-poison`. Nothing reads that queue yet: the seller
  uploads the photo again, or someone uploads the original under the same name.
- **A photo replaced, or an item deleted, while the function runs**: after writing, the function checks that the
  original still exists, and deletes what it wrote if not. If the instance dies between the two, unused files can stay.

## Trigger and scaling

The trigger is a blob trigger with two sources, chosen by the setting `PHOTOS_TRIGGER`:

| Where | Source | How the function learns of a new file |
| --- | --- | --- |
| Azure | `EventGrid` | Event Grid calls the function right after the upload; the Flex Consumption plan supports only this one |
| Docker Compose | `LogsAndContainerScan` (`PHOTOS_TRIGGER=scan`) | Azurite sends no events, so the host looks for new files every few seconds |

One instance works on up to 4 photos at once (`maxDegreeOfParallelism` in [`host.json`](host.json)), because decoding is
limited by memory. Four ordinary photos of 12 megapixels take about 290 MB together (measured), four of the largest
accepted ones over a gigabyte, so an instance needs 2048 MB. More photos mean more instances; how many at most is a
setting of the function app.

## Configuration

| Setting | Purpose | In Compose |
| --- | --- | --- |
| `PhotosStorage` | connection string of the storage account | Azurite |
| `PhotosStorage__blobServiceUri` | used instead of the above in Azure: the account's address. The function signs in with its managed identity, so there is no key | not set |
| `PhotosStorage__queueServiceUri` | in Azure also the address of the account's queues, for `webjobs-blobtrigger-poison` | not set |
| `PHOTOS_TRIGGER` | `scan` or not set (Event Grid) | `scan` |
| `AzureWebJobsStorage` | storage for the host's own records; in Azure `AzureWebJobsStorage__blobServiceUri` and `__queueServiceUri`, again without a key. The setting itself must not exist there, not even empty: the host would then ignore the addresses | Azurite |

On the photos account the identity needs the roles *Storage Blob Data Owner* and *Storage Queue Data Contributor*.

## Development

Needs Node.js 24.

```shell
npm ci
npm run lint
npm test
npm run build
```

The whole path, from upload to thumbnail, runs in Docker Compose of
[`platform`](https://github.com/rso-auctions/platform#docker-compose):

```shell
npm run build
docker compose -f ../platform/compose/compose.yaml up -d --build thumbnail-function
docker compose -f ../platform/compose/compose.yaml logs -f thumbnail-function
```

| File | Content |
| --- | --- |
| [`src/functions.ts`](src/functions.ts) | registers the function and its trigger |
| [`src/thumbnails.ts`](src/thumbnails.ts) | what happens for one photo |
| [`src/sizes.ts`](src/sizes.ts) | the sizes, made with [sharp](https://sharp.pixelplumbing.com) |
| [`src/storage.ts`](src/storage.ts) | connection to Blob Storage |

**Deploying to Azure.** The resources come from Terraform
([`platform/terraform`](https://github.com/rso-auctions/platform/tree/dev/terraform)). sharp has native code, so the
package gets its Linux variant:

```shell
npm ci && npm run build
rm -rf package package.zip && mkdir package && cp -r dist host.json package.json package-lock.json package/
(cd package && npm ci --omit=dev --os=linux --cpu=x64 --libc=glibc && zip -qr ../package.zip .)
az functionapp deployment source config-zip -g rso-photos-rg -n <name from terraform output> --src package.zip
```

Branches: work goes to `dev`, `main` is the released state.
