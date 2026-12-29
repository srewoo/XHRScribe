/** Small, valid files people can download to try the importer. */
export const sampleHAR = {
  log: {
    version: "1.2",
    creator: { name: "XHRScribe Sample", version: "1.0" },
    entries: [
      {
        _resourceType: "xhr",
        startedDateTime: "2024-01-15T10:30:00.000Z",
        time: 150,
        request: {
          method: "GET",
          url: "https://jsonplaceholder.typicode.com/posts/1",
          httpVersion: "HTTP/1.1",
          headers: [{ name: "Accept", value: "application/json" }],
          queryString: [],
          cookies: [],
          headersSize: -1,
          bodySize: 0
        },
        response: {
          status: 200,
          statusText: "OK",
          httpVersion: "HTTP/1.1",
          headers: [{ name: "Content-Type", value: "application/json; charset=utf-8" }],
          cookies: [],
          content: {
            size: 292,
            mimeType: "application/json",
            text: '{"userId":1,"id":1,"title":"Sample Post","body":"Sample content"}'
          },
          redirectURL: "",
          headersSize: -1,
          bodySize: 292
        },
        cache: {},
        timings: { blocked: -1, dns: -1, connect: -1, send: 0, wait: 150, receive: 0, ssl: -1 }
      }
    ]
  }
};

export const samplePostman = {
  info: {
    name: "Sample API Collection",
    schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
  },
  item: [
    {
      name: "Get Posts",
      request: {
        method: "GET",
        header: [],
        url: {
          raw: "https://jsonplaceholder.typicode.com/posts",
          protocol: "https",
          host: ["jsonplaceholder", "typicode", "com"],
          path: ["posts"]
        }
      }
    },
    {
      name: "Create Post",
      request: {
        method: "POST",
        header: [
          {
            key: "Content-Type",
            value: "application/json"
          }
        ],
        body: {
          mode: "raw",
          raw: '{"title": "Sample Post", "body": "This is a sample post", "userId": 1}'
        },
        url: {
          raw: "https://jsonplaceholder.typicode.com/posts",
          protocol: "https",
          host: ["jsonplaceholder", "typicode", "com"],
          path: ["posts"]
        }
      }
    }
  ]
};
