import { describe, expect, it, vi } from "vitest";
import {
  authMode,
  buildOAuth,
  isServiceReporter,
  reporterFrom,
  staticTokenVerifier,
} from "./auth.js";

const TENANT = "11111111-2222-4333-8444-555555555555";
const CLIENT = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

describe("authMode (Policy)", () => {
  it("aktiviert Entra, wenn Tenant und Client gesetzt sind", () => {
    expect(
      authMode({ ENTRA_TENANT_ID: TENANT, ENTRA_CLIENT_ID: CLIENT, NODE_ENV: "production" }),
    ).toBe("entra");
  });

  it("ist ohne Konfiguration offen, auch in Produktion (Entra ist optional)", () => {
    expect(authMode({})).toBe("open");
    expect(authMode({ NODE_ENV: "production" })).toBe("open");
    expect(authMode({ NODE_ENV: "test" })).toBe("open");
  });

  it("lehnt halb konfigurierte Auth ab, auch ausserhalb von Produktion", () => {
    expect(authMode({ ENTRA_TENANT_ID: TENANT })).toBe("invalid");
    expect(authMode({ ENTRA_CLIENT_ID: CLIENT, NODE_ENV: "development" })).toBe("invalid");
  });

  it("erlaubt AUTH_DISABLED nur als explizites 'true'", () => {
    expect(authMode({ AUTH_DISABLED: "true", NODE_ENV: "production" })).toBe("disabled");
    expect(authMode({ AUTH_DISABLED: "TRUE", NODE_ENV: "production" })).toBe("disabled");
    expect(authMode({ AUTH_DISABLED: "1", ENTRA_TENANT_ID: TENANT, ENTRA_CLIENT_ID: CLIENT })).toBe(
      "entra",
    );
    expect(authMode({ AUTH_DISABLED: "false", ENTRA_TENANT_ID: TENANT })).toBe("invalid");
  });

  it("laesst AUTH_DISABLED Vorrang vor einer Entra-Konfiguration", () => {
    expect(
      authMode({ AUTH_DISABLED: "true", ENTRA_TENANT_ID: TENANT, ENTRA_CLIENT_ID: CLIENT }),
    ).toBe("disabled");
  });
});

describe("buildOAuth", () => {
  it("liefert offen = undefined und warnt bei AUTH_DISABLED", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(buildOAuth({ AUTH_DISABLED: "true", NODE_ENV: "production" })).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("AUTH_DISABLED"));
    warn.mockRestore();
  });

  it("laeuft ohne Konfiguration offen und warnt", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(buildOAuth({ NODE_ENV: "production" })).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("ohne Login"));
    warn.mockRestore();
  });

  it("bricht bei halb konfigurierter Auth erst beim Start ab, nicht beim Import", async () => {
    const provider = buildOAuth({ NODE_ENV: "production", ENTRA_TENANT_ID: TENANT });
    expect(provider).toBeDefined(); // Import/Build darf nicht werfen
    await expect(provider?.resolve()).rejects.toThrow(/ENTRA_TENANT_ID/);
  });

  it("baut mit Konfiguration einen Provider", () => {
    const provider = buildOAuth({
      ENTRA_TENANT_ID: TENANT,
      ENTRA_CLIENT_ID: CLIENT,
      NODE_ENV: "production",
    });
    expect(provider).toBeDefined();
    expect(typeof provider?.resolve).toBe("function");
  });
});

describe("reporterFrom", () => {
  it("liest die Identitaet aus Entra-Claims", () => {
    expect(
      reporterFrom({
        extra: {
          subject: "sub-1",
          oid: "oid-1",
          name: "Test Person",
          preferred_username: "test.person@example.test",
        },
      }),
    ).toEqual({
      id: "oid-1",
      name: "Test Person",
      username: "test.person@example.test",
    });
  });

  it("faellt auf sub/upn zurueck und ignoriert leere Werte", () => {
    expect(
      reporterFrom({ extra: { subject: "sub-1", upn: "u@example.test", name: "  " } }),
    ).toEqual({
      id: "sub-1",
      name: undefined,
      username: "u@example.test",
    });
  });

  it("liefert undefined ohne Token bzw. ohne Identitaet", () => {
    expect(reporterFrom(undefined)).toBeUndefined();
    expect(reporterFrom({ extra: {} })).toBeUndefined();
    expect(reporterFrom({ extra: { name: 42 } })).toBeUndefined();
  });
});

describe("statischer Token (MCP_STATIC_TOKEN)", () => {
  const TOKEN = "x".repeat(32);

  it("aktiviert den Modus static ab 32 Zeichen", () => {
    expect(authMode({ MCP_STATIC_TOKEN: TOKEN })).toBe("static");
  });

  it("lehnt zu kurze Token und die Kombination mit Entra ab", () => {
    expect(authMode({ MCP_STATIC_TOKEN: "kurz" })).toBe("invalid");
    expect(authMode({ MCP_STATIC_TOKEN: TOKEN, ENTRA_TENANT_ID: TENANT })).toBe("invalid");
    expect(
      authMode({ MCP_STATIC_TOKEN: TOKEN, ENTRA_TENANT_ID: TENANT, ENTRA_CLIENT_ID: CLIENT }),
    ).toBe("invalid");
  });

  it("laesst AUTH_DISABLED weiterhin Vorrang", () => {
    expect(authMode({ AUTH_DISABLED: "true", MCP_STATIC_TOKEN: TOKEN })).toBe("disabled");
  });

  it("mountet keinen OAuth-Provider im Modus static", () => {
    expect(buildOAuth({ MCP_STATIC_TOKEN: TOKEN })).toBeUndefined();
  });

  it("bricht bei Fehlkonfiguration beim Start ab", async () => {
    const provider = buildOAuth({ MCP_STATIC_TOKEN: "kurz" });
    await expect(provider?.resolve()).rejects.toThrow(/Auth falsch konfiguriert/);
  });

  it("akzeptiert nur den exakten Token und liefert eine Dienstidentitaet", async () => {
    const verifier = staticTokenVerifier(TOKEN);
    const info = await verifier.verifyAccessToken(TOKEN);
    expect(info.expiresAt).toBeGreaterThan(Date.now() / 1000);
    const reporter = reporterFrom(info);
    expect(isServiceReporter(reporter)).toBe(true);

    await expect(verifier.verifyAccessToken("y".repeat(32))).rejects.toThrow();
    await expect(verifier.verifyAccessToken(`${TOKEN}x`)).rejects.toThrow();
    await expect(verifier.verifyAccessToken("")).rejects.toThrow();
  });

  it("hält Personen nicht fuer Dienste", () => {
    expect(isServiceReporter({ id: "abc", name: "Test Person" })).toBe(false);
    expect(isServiceReporter(undefined)).toBe(false);
  });
});
