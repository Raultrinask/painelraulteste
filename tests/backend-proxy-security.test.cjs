const test = require("node:test");
const assert = require("node:assert/strict");
const { clientIpFromRequest, resolveCorsOrigin } = require("../backend/src/server.js");

function withEnv(values, callback) {
  const original = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  try {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    callback();
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function request(peer, forwarded, origin) {
  return {
    socket: { remoteAddress: peer },
    headers: { "x-forwarded-for": forwarded, origin },
  };
}

test("um visitante direto não pode falsificar o IP do rate limiter", () => {
  withEnv({ TRUST_PROXY: "1", TRUSTED_PROXY_IPS: "127.0.0.1" }, () => {
    for (const fake of ["198.51.100.1", "198.51.100.2", "198.51.100.3"]) {
      assert.equal(clientIpFromRequest(request("203.0.113.10", fake)), "203.0.113.10");
    }
  });
});

test("o proxy confiável usa o último IP, não o primeiro enviado pelo visitante", () => {
  withEnv({ TRUST_PROXY: "1", TRUSTED_PROXY_IPS: "127.0.0.1" }, () => {
    assert.equal(clientIpFromRequest(request("::ffff:127.0.0.1", "198.51.100.1, 203.0.113.10")), "203.0.113.10");
    assert.equal(clientIpFromRequest(request("127.0.0.1", "198.51.100.2, 203.0.113.10")), "203.0.113.10");
  });
});

test("cabeçalhos malformados e modo sem proxy nunca alteram o IP", () => {
  withEnv({ TRUST_PROXY: "1", TRUSTED_PROXY_IPS: "127.0.0.1" }, () => {
    assert.equal(clientIpFromRequest(request("127.0.0.1", "not-an-ip")), "127.0.0.1");
    assert.equal(clientIpFromRequest(request("127.0.0.1", "1".repeat(2050))), "127.0.0.1");
  });
  withEnv({ TRUST_PROXY: "0", TRUSTED_PROXY_IPS: "127.0.0.1" }, () => {
    assert.equal(clientIpFromRequest(request("127.0.0.1", "203.0.113.10")), "127.0.0.1");
  });
});

test("origem localhost arbitrária não pode acessar respostas via CORS", () => {
  withEnv({ ALLOWED_ORIGINS: "http://localhost:5173" }, () => {
    assert.equal(resolveCorsOrigin(request("127.0.0.1", "", "http://localhost:5173")), "http://localhost:5173");
    assert.equal(resolveCorsOrigin(request("127.0.0.1", "", "http://localhost:9999")), null);
    assert.equal(resolveCorsOrigin(request("127.0.0.1", "", "https://evil.example")), null);
  });
});
