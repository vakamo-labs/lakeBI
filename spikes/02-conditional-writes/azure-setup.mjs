// Creates container + CORS rule on Azurite and prints a container SAS URL (what Lakekeeper would vend).
// AZURITE_KEY = Azurite's documented dev account key (see Microsoft's Azurite docs, 'Well-known storage account and key').
import { BlobServiceClient, StorageSharedKeyCredential, generateBlobSASQueryParameters, ContainerSASPermissions } from '@azure/storage-blob';
const account = 'devstoreaccount1';
const key = process.env.AZURITE_KEY;
if (!key) throw new Error('set AZURITE_KEY (Azurite dev account key)');
const cred = new StorageSharedKeyCredential(account, key);
const endpoint = process.argv[2] ?? 'http://127.0.0.1:9402/devstoreaccount1';
const svc = new BlobServiceClient(endpoint, cred);
await svc.setProperties({ cors: [{ allowedOrigins: 'http://localhost:5198', allowedMethods: 'GET,PUT,HEAD,DELETE',
  allowedHeaders: '*', exposedHeaders: 'ETag,x-ms-*', maxAgeInSeconds: 600 }] });
const c = svc.getContainerClient('lakebi'); await c.createIfNotExists();
const sas = generateBlobSASQueryParameters({ containerName: 'lakebi', permissions: ContainerSASPermissions.parse('rcwl'),
  expiresOn: new Date(Date.now() + 3600e3) }, cred).toString();
console.log(`${endpoint}/lakebi?${sas}`);
