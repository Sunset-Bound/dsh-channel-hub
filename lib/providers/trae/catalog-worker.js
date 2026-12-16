import { parentPort, workerData } from "node:worker_threads";
import { syncCatalog, syncState } from "./catalog-sync.js";
const { product, file, path, account } = workerData;
syncCatalog(product, file, { path, account, force: true });
parentPort.postMessage(syncState(file));
