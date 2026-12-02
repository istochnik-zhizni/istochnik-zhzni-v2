import { appPromise } from "../dist/index.js";

export default async function handler(req, res) {
  const app = await appPromise;
  app(req, res);
}
