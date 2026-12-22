import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import axios, { InternalAxiosRequestConfig } from "axios";
import { PaperlessAPI } from "./PaperlessAPI";

const originalAdapter = axios.defaults.adapter;
const requests: InternalAxiosRequestConfig[] = [];

before(() => {
  axios.defaults.adapter = async (config) => {
    requests.push(config);
    return { data: {}, status: 200, statusText: "OK", headers: {}, config };
  };
});

after(() => {
  axios.defaults.adapter = originalAdapter;
});

test("every request to Paperless has a timeout", async () => {
  const api = new PaperlessAPI("http://paperless", "token");
  await api.getDocument(1);
  await api.processMailAccount(1);
  await api.postDocument(Buffer.from("x"), "a.txt");
  await api.downloadDocument(1);
  await api.getThumbnail(1);
  assert.deepEqual(
    requests.map((request) => request.timeout),
    [60000, 300000, 300000, 300000, 60000]
  );
});
