const express = require("express");
const path = require("path");
const fs = require("fs");
const sqlite3 = require("sqlite3").verbose();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { AsyncLocalStorage } = require("async_hooks");

/** Load `/.env` into process.env (no extra npm package). */
function loadEnvFile() {
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) return;
  let text = fs.readFileSync(envPath, "utf8");
  text = text.replace(/^\uFEFF/, "");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!key) continue;
    const fromFile =
      key.startsWith("AMANA_") ||
      key.startsWith("NAHAH_") ||
      key.startsWith("TERRY_") ||
      key.startsWith("CESS_") ||
      key.startsWith("TERRY_AND_CESS_") ||
      key.startsWith("TAC_") ||
      key.startsWith("MAINA_FAITH_CESS_") ||
      key.startsWith("MFC_") ||
      key.startsWith("ROSE_") ||
      key.startsWith("UFARAY_") ||
      key.startsWith("WATER_BILLS_") ||
      key.startsWith("ELECTRICITY_BILLS_") ||
      key.startsWith("HOME_CHICKENS_") ||
      key.startsWith("CAR_IMPORTS_") ||
      key.startsWith("AUTOGAS_") ||
      key.startsWith("SPARK_PLUGS_") ||
      key.startsWith("SHOP_") ||
      key.startsWith("VEHICLE_") ||
      key === "JWT_SECRET";
    if (fromFile || process.env[key] === undefined) process.env[key] = val;
  }
}
loadEnvFile();

const app = express();
const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET || "amana-inventory-secret-change-me";

/** First-time login accounts (only created when the users table is empty). Override via .env â€” see env.example */
const AMANA_OWNER_USERNAME = String(process.env.AMANA_OWNER_USERNAME || "owner").trim() || "owner";
const AMANA_OWNER_PASSWORD = String(process.env.AMANA_OWNER_PASSWORD || "Owner@123");
const AMANA_OWNER_FULL_NAME = String(process.env.AMANA_OWNER_FULL_NAME || "Shop Owner").trim() || "Shop Owner";
const AMANA_EMPLOYEE_USERNAME = String(process.env.AMANA_EMPLOYEE_USERNAME || "employee").trim() || "employee";
const AMANA_EMPLOYEE_PASSWORD = String(process.env.AMANA_EMPLOYEE_PASSWORD || "Employee@123");
const AMANA_EMPLOYEE_FULL_NAME = String(process.env.AMANA_EMPLOYEE_FULL_NAME || "Shop Employee").trim() || "Shop Employee";
const VEHICLE_ADMIN_USERNAME = String(process.env.VEHICLE_ADMIN_USERNAME || "vehicleadmin").trim() || "vehicleadmin";
const VEHICLE_ADMIN_PASSWORD = String(process.env.VEHICLE_ADMIN_PASSWORD || "VehicleAdmin@123");
const VEHICLE_ADMIN_FULL_NAME = String(process.env.VEHICLE_ADMIN_FULL_NAME || "Vehicle Admin").trim() || "Vehicle Admin";

function tenantLoginEnv(tenant) {
  const t = normalizeAppTenant(tenant);
  if (t === "terry") {
    const terryOwnerUsername = String(process.env.TERRY_OWNER_USERNAME || "").trim();
    const terryOwnerPassword = String(process.env.TERRY_OWNER_PASSWORD || "");
    const terryOwnerFullName = String(process.env.TERRY_OWNER_FULL_NAME || "").trim();
    const terryEmployeeUsername = String(process.env.TERRY_EMPLOYEE_USERNAME || "").trim();
    const terryEmployeePassword = String(process.env.TERRY_EMPLOYEE_PASSWORD || "");
    const terryEmployeeFullName = String(process.env.TERRY_EMPLOYEE_FULL_NAME || "").trim();
    return {
      tenant: "terry",
      owner: {
        username: terryOwnerUsername || AMANA_OWNER_USERNAME,
        password: terryOwnerPassword || AMANA_OWNER_PASSWORD,
        fullName: terryOwnerFullName || AMANA_OWNER_FULL_NAME,
      },
      employee: {
        username: terryEmployeeUsername || AMANA_EMPLOYEE_USERNAME,
        password: terryEmployeePassword || AMANA_EMPLOYEE_PASSWORD,
        fullName: terryEmployeeFullName || AMANA_EMPLOYEE_FULL_NAME,
      },
      sourceLabel:
        terryOwnerUsername || terryEmployeeUsername || terryOwnerPassword || terryEmployeePassword
          ? "TERRY_*"
          : "AMANA_* (fallback)",
    };
  }
  if (t === "cess") {
    const cessOwnerUsername = String(process.env.CESS_OWNER_USERNAME || "").trim();
    const cessOwnerPassword = String(process.env.CESS_OWNER_PASSWORD || "");
    const cessOwnerFullName = String(process.env.CESS_OWNER_FULL_NAME || "").trim();
    const cessEmployeeUsername = String(process.env.CESS_EMPLOYEE_USERNAME || "").trim();
    const cessEmployeePassword = String(process.env.CESS_EMPLOYEE_PASSWORD || "");
    const cessEmployeeFullName = String(process.env.CESS_EMPLOYEE_FULL_NAME || "").trim();
    return {
      tenant: "cess",
      owner: {
        username: cessOwnerUsername || AMANA_OWNER_USERNAME,
        password: cessOwnerPassword || AMANA_OWNER_PASSWORD,
        fullName: cessOwnerFullName || AMANA_OWNER_FULL_NAME,
      },
      employee: {
        username: cessEmployeeUsername || AMANA_EMPLOYEE_USERNAME,
        password: cessEmployeePassword || AMANA_EMPLOYEE_PASSWORD,
        fullName: cessEmployeeFullName || AMANA_EMPLOYEE_FULL_NAME,
      },
      sourceLabel:
        cessOwnerUsername || cessEmployeeUsername || cessOwnerPassword || cessEmployeePassword
          ? "CESS_*"
          : "AMANA_* (fallback)",
    };
  }
  if (t === "terry-and-cess") {
    const tacOwnerUsername = String(process.env.TERRY_AND_CESS_OWNER_USERNAME || process.env.TAC_OWNER_USERNAME || "").trim();
    const tacOwnerPassword = String(process.env.TERRY_AND_CESS_OWNER_PASSWORD || process.env.TAC_OWNER_PASSWORD || "");
    const tacOwnerFullName = String(process.env.TERRY_AND_CESS_OWNER_FULL_NAME || process.env.TAC_OWNER_FULL_NAME || "").trim();
    const tacEmployeeUsername = String(process.env.TERRY_AND_CESS_EMPLOYEE_USERNAME || process.env.TAC_EMPLOYEE_USERNAME || "").trim();
    const tacEmployeePassword = String(process.env.TERRY_AND_CESS_EMPLOYEE_PASSWORD || process.env.TAC_EMPLOYEE_PASSWORD || "");
    const tacEmployeeFullName = String(process.env.TERRY_AND_CESS_EMPLOYEE_FULL_NAME || process.env.TAC_EMPLOYEE_FULL_NAME || "").trim();
    return {
      tenant: "terry-and-cess",
      owner: {
        username: tacOwnerUsername || AMANA_OWNER_USERNAME,
        password: tacOwnerPassword || AMANA_OWNER_PASSWORD,
        fullName: tacOwnerFullName || AMANA_OWNER_FULL_NAME,
      },
      employee: {
        username: tacEmployeeUsername || AMANA_EMPLOYEE_USERNAME,
        password: tacEmployeePassword || AMANA_EMPLOYEE_PASSWORD,
        fullName: tacEmployeeFullName || AMANA_EMPLOYEE_FULL_NAME,
      },
      sourceLabel:
        tacOwnerUsername || tacEmployeeUsername || tacOwnerPassword || tacEmployeePassword
          ? "TERRY_AND_CESS_* / TAC_*"
          : "AMANA_* (fallback)",
    };
  }
  if (t === "maina-faith-cess") {
    const mfcOwnerUsername = String(process.env.MAINA_FAITH_CESS_OWNER_USERNAME || process.env.MFC_OWNER_USERNAME || "").trim();
    const mfcOwnerPassword = String(process.env.MAINA_FAITH_CESS_OWNER_PASSWORD || process.env.MFC_OWNER_PASSWORD || "");
    const mfcOwnerFullName = String(process.env.MAINA_FAITH_CESS_OWNER_FULL_NAME || process.env.MFC_OWNER_FULL_NAME || "").trim();
    const mfcEmployeeUsername = String(process.env.MAINA_FAITH_CESS_EMPLOYEE_USERNAME || process.env.MFC_EMPLOYEE_USERNAME || "").trim();
    const mfcEmployeePassword = String(process.env.MAINA_FAITH_CESS_EMPLOYEE_PASSWORD || process.env.MFC_EMPLOYEE_PASSWORD || "");
    const mfcEmployeeFullName = String(process.env.MAINA_FAITH_CESS_EMPLOYEE_FULL_NAME || process.env.MFC_EMPLOYEE_FULL_NAME || "").trim();
    const defaultEmployeeUsername = "employee";
    const defaultEmployeePassword = "Employee@123";
    const defaultEmployeeFullName = "Maina+Faith+Cess Employee";
    return {
      tenant: "maina-faith-cess",
      ownerOnly: true,
      owner: {
        username: mfcOwnerUsername || AMANA_OWNER_USERNAME,
        password: mfcOwnerPassword || AMANA_OWNER_PASSWORD,
        fullName: mfcOwnerFullName || AMANA_OWNER_FULL_NAME,
      },
      employee: {
        // Keep tenant employee defaults isolated so owner-only env setup does not
        // accidentally collide with AMANA employee usernames and fail initialization.
        username: mfcEmployeeUsername || defaultEmployeeUsername,
        password: mfcEmployeePassword || defaultEmployeePassword,
        fullName: mfcEmployeeFullName || defaultEmployeeFullName,
      },
      sourceLabel:
        mfcOwnerUsername || mfcEmployeeUsername || mfcOwnerPassword || mfcEmployeePassword
          ? "MAINA_FAITH_CESS_* / MFC_*"
          : "AMANA_* (fallback)",
    };
  }
  if (t === "shop") {
    const shopOwnerUsername = String(process.env.SHOP_OWNER_USERNAME || "").trim();
    const shopOwnerPassword = String(process.env.SHOP_OWNER_PASSWORD || "");
    const shopOwnerFullName = String(process.env.SHOP_OWNER_FULL_NAME || "").trim();
    const shopEmployeeUsername = String(process.env.SHOP_EMPLOYEE_USERNAME || "").trim();
    const shopEmployeePassword = String(process.env.SHOP_EMPLOYEE_PASSWORD || "");
    const shopEmployeeFullName = String(process.env.SHOP_EMPLOYEE_FULL_NAME || "").trim();
    return {
      tenant: "shop",
      owner: {
        username: shopOwnerUsername || AMANA_OWNER_USERNAME,
        password: shopOwnerPassword || AMANA_OWNER_PASSWORD,
        fullName: shopOwnerFullName || AMANA_OWNER_FULL_NAME,
      },
      employee: {
        username: shopEmployeeUsername || AMANA_EMPLOYEE_USERNAME,
        password: shopEmployeePassword || AMANA_EMPLOYEE_PASSWORD,
        fullName: shopEmployeeFullName || AMANA_EMPLOYEE_FULL_NAME,
      },
      sourceLabel:
        shopOwnerUsername || shopEmployeeUsername || shopOwnerPassword || shopEmployeePassword
          ? "SHOP_*"
          : "AMANA_* (fallback)",
    };
  }
  if (t === "nahah") {
    const nahahOwnerUsername = String(process.env.NAHAH_OWNER_USERNAME || "").trim();
    const nahahOwnerPassword = String(process.env.NAHAH_OWNER_PASSWORD || "");
    const nahahOwnerFullName = String(process.env.NAHAH_OWNER_FULL_NAME || "").trim();
    const nahahEmployeeUsername = String(process.env.NAHAH_EMPLOYEE_USERNAME || "").trim();
    const nahahEmployeePassword = String(process.env.NAHAH_EMPLOYEE_PASSWORD || "");
    const nahahEmployeeFullName = String(process.env.NAHAH_EMPLOYEE_FULL_NAME || "").trim();
    return {
      tenant: "nahah",
      owner: {
        username: nahahOwnerUsername || AMANA_OWNER_USERNAME,
        password: nahahOwnerPassword || AMANA_OWNER_PASSWORD,
        fullName: nahahOwnerFullName || AMANA_OWNER_FULL_NAME,
      },
      employee: {
        username: nahahEmployeeUsername || AMANA_EMPLOYEE_USERNAME,
        password: nahahEmployeePassword || AMANA_EMPLOYEE_PASSWORD,
        fullName: nahahEmployeeFullName || AMANA_EMPLOYEE_FULL_NAME,
      },
      sourceLabel:
        nahahOwnerUsername || nahahEmployeeUsername || nahahOwnerPassword || nahahEmployeePassword
          ? "NAHAH_*"
          : "AMANA_* (fallback)",
    };
  }
  if (t === "rose") {
    const roseOwnerUsername = String(process.env.ROSE_OWNER_USERNAME || "").trim();
    const roseOwnerPassword = String(process.env.ROSE_OWNER_PASSWORD || "");
    const roseOwnerFullName = String(process.env.ROSE_OWNER_FULL_NAME || "").trim();
    const roseEmployeeUsername = String(process.env.ROSE_EMPLOYEE_USERNAME || "").trim();
    const roseEmployeePassword = String(process.env.ROSE_EMPLOYEE_PASSWORD || "");
    const roseEmployeeFullName = String(process.env.ROSE_EMPLOYEE_FULL_NAME || "").trim();
    return {
      tenant: "rose",
      owner: {
        username: roseOwnerUsername || AMANA_OWNER_USERNAME,
        password: roseOwnerPassword || AMANA_OWNER_PASSWORD,
        fullName: roseOwnerFullName || AMANA_OWNER_FULL_NAME,
      },
      employee: {
        username: roseEmployeeUsername || AMANA_EMPLOYEE_USERNAME,
        password: roseEmployeePassword || AMANA_EMPLOYEE_PASSWORD,
        fullName: roseEmployeeFullName || AMANA_EMPLOYEE_FULL_NAME,
      },
      sourceLabel:
        roseOwnerUsername || roseEmployeeUsername || roseOwnerPassword || roseEmployeePassword
          ? "ROSE_*"
          : "AMANA_* (fallback)",
    };
  }
  if (t === "home-chickens") {
    const homeChickensOwnerUsername = String(process.env.HOME_CHICKENS_OWNER_USERNAME || "").trim();
    const homeChickensOwnerPassword = String(process.env.HOME_CHICKENS_OWNER_PASSWORD || "");
    const homeChickensOwnerFullName = String(process.env.HOME_CHICKENS_OWNER_FULL_NAME || "").trim();
    const homeChickensEmployeeUsername = String(process.env.HOME_CHICKENS_EMPLOYEE_USERNAME || "").trim();
    const homeChickensEmployeePassword = String(process.env.HOME_CHICKENS_EMPLOYEE_PASSWORD || "");
    const homeChickensEmployeeFullName = String(process.env.HOME_CHICKENS_EMPLOYEE_FULL_NAME || "").trim();
    return {
      tenant: "home-chickens",
      owner: {
        username: homeChickensOwnerUsername || AMANA_OWNER_USERNAME,
        password: homeChickensOwnerPassword || AMANA_OWNER_PASSWORD,
        fullName: homeChickensOwnerFullName || AMANA_OWNER_FULL_NAME,
      },
      employee: {
        username: homeChickensEmployeeUsername || AMANA_EMPLOYEE_USERNAME,
        password: homeChickensEmployeePassword || AMANA_EMPLOYEE_PASSWORD,
        fullName: homeChickensEmployeeFullName || AMANA_EMPLOYEE_FULL_NAME,
      },
      sourceLabel:
        homeChickensOwnerUsername || homeChickensEmployeeUsername || homeChickensOwnerPassword || homeChickensEmployeePassword
          ? "HOME_CHICKENS_*"
          : "AMANA_* (fallback)",
    };
  }
  if (t === "spark-plugs") {
    const ownerUsername = String(process.env.SPARK_PLUGS_OWNER_USERNAME || "").trim();
    const ownerPassword = String(process.env.SPARK_PLUGS_OWNER_PASSWORD || "");
    const ownerFullName = String(process.env.SPARK_PLUGS_OWNER_FULL_NAME || "").trim();
    const employeeUsername = String(process.env.SPARK_PLUGS_EMPLOYEE_USERNAME || "").trim();
    const employeePassword = String(process.env.SPARK_PLUGS_EMPLOYEE_PASSWORD || "");
    const employeeFullName = String(process.env.SPARK_PLUGS_EMPLOYEE_FULL_NAME || "").trim();
    return {
      tenant: "spark-plugs",
      owner: {
        username: ownerUsername || AMANA_OWNER_USERNAME,
        password: ownerPassword || AMANA_OWNER_PASSWORD,
        fullName: ownerFullName || "Spark Plugs Owner",
      },
      employee: {
        username: employeeUsername || AMANA_EMPLOYEE_USERNAME,
        password: employeePassword || AMANA_EMPLOYEE_PASSWORD,
        fullName: employeeFullName || "Spark Plugs Employee",
      },
      sourceLabel:
        ownerUsername || employeeUsername || ownerPassword || employeePassword
          ? "SPARK_PLUGS_*"
          : "AMANA_* (fallback)",
    };
  }
  if (t === "autogas") {
    const ownerUsername = String(process.env.AUTOGAS_OWNER_USERNAME || "").trim();
    const ownerPassword = String(process.env.AUTOGAS_OWNER_PASSWORD || "");
    const ownerFullName = String(process.env.AUTOGAS_OWNER_FULL_NAME || "").trim();
    const employeeUsername = String(process.env.AUTOGAS_EMPLOYEE_USERNAME || "").trim();
    const employeePassword = String(process.env.AUTOGAS_EMPLOYEE_PASSWORD || "");
    const employeeFullName = String(process.env.AUTOGAS_EMPLOYEE_FULL_NAME || "").trim();
    return {
      tenant: "autogas",
      owner: {
        username: ownerUsername || AMANA_OWNER_USERNAME,
        password: ownerPassword || AMANA_OWNER_PASSWORD,
        fullName: ownerFullName || "Autogas Owner",
      },
      employee: {
        username: employeeUsername || AMANA_EMPLOYEE_USERNAME,
        password: employeePassword || AMANA_EMPLOYEE_PASSWORD,
        fullName: employeeFullName || "Autogas Employee",
      },
      sourceLabel:
        ownerUsername || employeeUsername || ownerPassword || employeePassword
          ? "AUTOGAS_*"
          : "AMANA_* (fallback)",
    };
  }
  if (t === "car-imports") {
    const ownerUsername = String(process.env.CAR_IMPORTS_OWNER_USERNAME || "").trim();
    const ownerPassword = String(process.env.CAR_IMPORTS_OWNER_PASSWORD || "");
    const ownerFullName = String(process.env.CAR_IMPORTS_OWNER_FULL_NAME || "").trim();
    const employeeUsername = String(process.env.CAR_IMPORTS_EMPLOYEE_USERNAME || "").trim();
    const employeePassword = String(process.env.CAR_IMPORTS_EMPLOYEE_PASSWORD || "");
    const employeeFullName = String(process.env.CAR_IMPORTS_EMPLOYEE_FULL_NAME || "").trim();
    return {
      tenant: "car-imports",
      owner: {
        username: ownerUsername || AMANA_OWNER_USERNAME,
        password: ownerPassword || AMANA_OWNER_PASSWORD,
        fullName: ownerFullName || "Car Imports Owner",
      },
      employee: {
        username: employeeUsername || AMANA_EMPLOYEE_USERNAME,
        password: employeePassword || AMANA_EMPLOYEE_PASSWORD,
        fullName: employeeFullName || "Car Imports Employee",
      },
      sourceLabel:
        ownerUsername || employeeUsername || ownerPassword || employeePassword
          ? "CAR_IMPORTS_*"
          : "AMANA_* (fallback)",
    };
  }
  if (t === "water-bills") {
    const ownerUsername = String(process.env.WATER_BILLS_OWNER_USERNAME || "").trim();
    const ownerPassword = String(process.env.WATER_BILLS_OWNER_PASSWORD || "");
    const ownerFullName = String(process.env.WATER_BILLS_OWNER_FULL_NAME || "").trim();
    const employeeUsername = String(process.env.WATER_BILLS_EMPLOYEE_USERNAME || "").trim();
    const employeePassword = String(process.env.WATER_BILLS_EMPLOYEE_PASSWORD || "");
    const employeeFullName = String(process.env.WATER_BILLS_EMPLOYEE_FULL_NAME || "").trim();
    return {
      tenant: "water-bills",
      ownerOnly: true,
      owner: {
        username: ownerUsername || AMANA_OWNER_USERNAME,
        password: ownerPassword || AMANA_OWNER_PASSWORD,
        fullName: ownerFullName || "Water Bills Owner",
      },
      employee: {
        username: employeeUsername || AMANA_EMPLOYEE_USERNAME,
        password: employeePassword || AMANA_EMPLOYEE_PASSWORD,
        fullName: employeeFullName || "Water Bills Employee",
      },
      sourceLabel:
        ownerUsername || employeeUsername || ownerPassword || employeePassword
          ? "WATER_BILLS_*"
          : "AMANA_* (fallback)",
    };
  }
  if (t === "electricity-bills") {
    const ownerUsername = String(process.env.ELECTRICITY_BILLS_OWNER_USERNAME || "").trim();
    const ownerPassword = String(process.env.ELECTRICITY_BILLS_OWNER_PASSWORD || "");
    const ownerFullName = String(process.env.ELECTRICITY_BILLS_OWNER_FULL_NAME || "").trim();
    const employeeUsername = String(process.env.ELECTRICITY_BILLS_EMPLOYEE_USERNAME || "").trim();
    const employeePassword = String(process.env.ELECTRICITY_BILLS_EMPLOYEE_PASSWORD || "");
    const employeeFullName = String(process.env.ELECTRICITY_BILLS_EMPLOYEE_FULL_NAME || "").trim();
    return {
      tenant: "electricity-bills",
      ownerOnly: true,
      owner: {
        username: ownerUsername || AMANA_OWNER_USERNAME,
        password: ownerPassword || AMANA_OWNER_PASSWORD,
        fullName: ownerFullName || "Electricity Bills Owner",
      },
      employee: {
        username: employeeUsername || AMANA_EMPLOYEE_USERNAME,
        password: employeePassword || AMANA_EMPLOYEE_PASSWORD,
        fullName: employeeFullName || "Electricity Bills Employee",
      },
      sourceLabel:
        ownerUsername || employeeUsername || ownerPassword || employeePassword
          ? "ELECTRICITY_BILLS_*"
          : "AMANA_* (fallback)",
    };
  }
  if (t === "ufaray") {
    const ufarayOwnerUsername = String(
      process.env.UFARAY_OWNER_USERNAME || process.env.UFARAY_FEEDS_USERNAME || ""
    ).trim();
    const ufarayOwnerPassword = String(
      process.env.UFARAY_OWNER_PASSWORD || process.env.UFARAY_FEEDS_PASSWORD || ""
    );
    const ufarayOwnerFullName = String(
      process.env.UFARAY_OWNER_FULL_NAME || process.env.UFARAY_FEEDS_FULL_NAME || ""
    ).trim();
    const ufarayEmployeeUsername = String(process.env.UFARAY_EMPLOYEE_USERNAME || "").trim();
    const ufarayEmployeePassword = String(process.env.UFARAY_EMPLOYEE_PASSWORD || "");
    const ufarayEmployeeFullName = String(process.env.UFARAY_EMPLOYEE_FULL_NAME || "").trim();
    return {
      tenant: "ufaray",
      owner: {
        username: ufarayOwnerUsername || AMANA_OWNER_USERNAME,
        password: ufarayOwnerPassword || AMANA_OWNER_PASSWORD,
        fullName: ufarayOwnerFullName || AMANA_OWNER_FULL_NAME,
      },
      employee: {
        username: ufarayEmployeeUsername || AMANA_EMPLOYEE_USERNAME,
        password: ufarayEmployeePassword || AMANA_EMPLOYEE_PASSWORD,
        fullName: ufarayEmployeeFullName || AMANA_EMPLOYEE_FULL_NAME,
      },
      sourceLabel: ufarayOwnerUsername || ufarayEmployeeUsername || ufarayOwnerPassword || ufarayEmployeePassword ? "UFARAY_*" : "AMANA_* (fallback)",
    };
  }
  return {
    tenant: "amana",
    ownerOnly: false,
    owner: { username: AMANA_OWNER_USERNAME, password: AMANA_OWNER_PASSWORD, fullName: AMANA_OWNER_FULL_NAME },
    employee: { username: AMANA_EMPLOYEE_USERNAME, password: AMANA_EMPLOYEE_PASSWORD, fullName: AMANA_EMPLOYEE_FULL_NAME },
    sourceLabel: "AMANA_*",
  };
}

const tenantContext = new AsyncLocalStorage();
const dbByTenant = new Map();
const dbInitDone = new Set();
const dbInitInFlight = new Map();

function normalizeAppTenant(value) {
  const t = String(value || "amana").trim().toLowerCase();
  if (t === "ufaray") return "ufaray";
  if (t === "rose") return "rose";
  if (t === "home-chickens") return "home-chickens";
  if (t === "car-imports") return "car-imports";
  if (t === "autogas") return "autogas";
  if (t === "spark-plugs") return "spark-plugs";
  if (t === "terry") return "terry";
  if (t === "cess") return "cess";
  if (t === "terry-and-cess") return "terry-and-cess";
  if (t === "maina-faith-cess") return "maina-faith-cess";
  if (t === "shop") return "shop";
  if (t === "nahah") return "nahah";
  if (t === "water-bills") return "water-bills";
  if (t === "electricity-bills") return "electricity-bills";
  return "amana";
}

function activeTenant() {
  return normalizeAppTenant(tenantContext.getStore()?.tenant);
}

function dbFileNameForTenant(tenant) {
  const t = normalizeAppTenant(tenant);
  if (t === "terry") return "inventory-terry.db";
  if (t === "cess") return "inventory-cess.db";
  if (t === "terry-and-cess") return "inventory-terry-and-cess.db";
  if (t === "maina-faith-cess") return "inventory-maina-faith-cess.db";
  if (t === "shop") return "inventory-shop.db";
  if (t === "nahah") return "inventory-nahah.db";
  if (t === "rose") return "inventory-rose.db";
  if (t === "home-chickens") return "inventory-home-chickens.db";
  if (t === "car-imports") return "inventory-car-imports.db";
  if (t === "autogas") return "inventory-autogas.db";
  if (t === "spark-plugs") return "inventory-spark-plugs.db";
  if (t === "water-bills") return "inventory-water-bills.db";
  if (t === "electricity-bills") return "inventory-electricity-bills.db";
  return t === "ufaray" ? "inventory-ufaray.db" : "inventory.db";
}

function ensureDb(tenantOverride) {
  const tenant = normalizeAppTenant(tenantOverride || activeTenant());
  const cached = dbByTenant.get(tenant);
  if (cached) return cached;
  const dataDir = process.env.AMANA_DATA_DIR || path.join(__dirname, "data");
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const dbPath = path.join(dataDir, dbFileNameForTenant(tenant));
  const db = new sqlite3.Database(dbPath);
  dbByTenant.set(tenant, db);
  return db;
}

function runInTenantContext(tenant, fn) {
  const normalized = normalizeAppTenant(tenant);
  return new Promise((resolve, reject) => {
    tenantContext.run({ tenant: normalized }, () => {
      Promise.resolve()
        .then(fn)
        .then(resolve, reject);
    });
  });
}

async function ensureTenantInitialized(tenant) {
  const normalized = normalizeAppTenant(tenant);
  if (dbInitDone.has(normalized)) return;
  if (dbInitInFlight.has(normalized)) {
    await dbInitInFlight.get(normalized);
    return;
  }
  const initPromise = runInTenantContext(normalized, async () => {
    ensureDb(normalized);
    await initDb();
    dbInitDone.add(normalized);
  });
  dbInitInFlight.set(normalized, initPromise);
  try {
    await initPromise;
  } finally {
    dbInitInFlight.delete(normalized);
  }
}

/** Brand / feed types / bag sizes â€” single source (original Amana Kuku Feeds specification). */
const feedCatalog = require("./feedCatalog.json");

const FEEDERS_DRINKERS_CATALOG = [
  { name: "Drinker 10L", item_type: "drinker", capacity_liters: 10 },
  { name: "Drinker 3.5L", item_type: "drinker", capacity_liters: 3.5 },
  { name: "Drinker 3L", item_type: "drinker", capacity_liters: 3 },
  { name: "Drinker 1.5L", item_type: "drinker", capacity_liters: 1.5 },
  { name: "Drinker 0.75L", item_type: "drinker", capacity_liters: 0.75 },
  { name: "Feeder trough (Metal)", item_type: "feeder", capacity_liters: null },
  { name: "Feeder round big (Metal)", item_type: "feeder", capacity_liters: null },
  { name: "Feeder round small (Metal)", item_type: "feeder", capacity_liters: null },
  { name: "Feeder round big (Plastic)", item_type: "feeder", capacity_liters: null },
  { name: "Feeding trough (Plastic)", item_type: "feeder", capacity_liters: null },
  { name: "Jiko Big", item_type: "feeder", capacity_liters: null },
  { name: "Egg trays", item_type: "feeder", capacity_liters: null },
];

const MEDICAMENTS_CATALOG = [
  "Chick start 100g",
  "Chick start 500g",
  "Chick start 1kg",
  "Booster 100g",
  "Booster 500g",
  "Booster 1kg",
  "Livergen 100ml",
  "Kuku Antibiotic(Vetoxy 20)",
  "Paraffin 100ml",
  "Paraffin 250ml",
  "Jiko small",
];

function normalizeInventoryItemName(value) {
  return String(value || "").trim().toLowerCase();
}

async function getEffectiveFeedersDrinkersCatalog() {
  const custom = await all(
    "SELECT name, item_type FROM custom_catalog_items WHERE category = 'feeders-drinkers' ORDER BY id ASC"
  );
  const inventory = await all(
    `SELECT item_name AS name, item_type, capacity_liters
     FROM feeders_drinkers_inventory
     WHERE TRIM(COALESCE(item_name, '')) <> ''
     ORDER BY id ASC`
  );
  const merged = [
    ...FEEDERS_DRINKERS_CATALOG,
    ...custom.map((r) => ({ name: r.name, item_type: r.item_type || "feeder", capacity_liters: null })),
  ];
  const seen = new Set(merged.map((item) => normalizeInventoryItemName(item.name)));
  for (const row of inventory) {
    const name = String(row.name || "").trim();
    const key = normalizeInventoryItemName(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push({
      name,
      item_type: row.item_type === "drinker" ? "drinker" : "feeder",
      capacity_liters: row.capacity_liters == null ? null : Number(row.capacity_liters),
    });
  }
  return merged;
}

async function getEffectiveMedicamentsCatalog() {
  const custom = await all(
    "SELECT name FROM custom_catalog_items WHERE category = 'medicaments' ORDER BY id ASC"
  );
  return [...MEDICAMENTS_CATALOG, ...custom.map((r) => r.name)];
}

async function resolveFeederDrinkerItem(name) {
  const n = normalizeInventoryItemName(name);
  const catalog = await getEffectiveFeedersDrinkersCatalog();
  return catalog.find((i) => normalizeInventoryItemName(i.name) === n) || null;
}

async function resolveMedicamentItem(name) {
  const n = normalizeInventoryItemName(name);
  const catalog = await getEffectiveMedicamentsCatalog();
  const match = catalog.find((i) => normalizeInventoryItemName(i) === n);
  return match || null;
}

/** Day-old chick brands â€” buying/selling per chick and margins are tracked in `chicken_breeds`. Override via `public/chickenBreeds.json` (array of strings). */
function loadChickenBreedsList() {
  const defaultBreeds = ["Irvines", "Supreme", "Isinya", "Silverland", "Kenchick", "Jumbo", "Suguna"];
  try {
    const p = path.join(__dirname, "public", "chickenBreeds.json");
    if (fs.existsSync(p)) {
      const raw = JSON.parse(fs.readFileSync(p, "utf8"));
      if (Array.isArray(raw) && raw.length) {
        return raw.map((x) => String(x || "").trim()).filter(Boolean);
      }
    }
  } catch (_e) {
    // eslint-disable-next-line no-console
    console.warn("Could not read public/chickenBreeds.json; using default breed list.");
  }
  return defaultBreeds;
}

function sanitizeChickenBreedName(name) {
  const s = String(name || "")
    .trim()
    .replace(/\s+/g, " ");
  if (!s || s.length > 80) return null;
  return s;
}

/** Breed must exist in `chicken_breeds` (includes owner-added breeds). */
async function resolveChickenBreed(name) {
  const s = sanitizeChickenBreedName(name);
  if (!s) return null;
  const exact = await get("SELECT breed FROM chicken_breeds WHERE breed = ?", [s]);
  if (exact) return exact.breed;
  const ci = await get("SELECT breed FROM chicken_breeds WHERE LOWER(breed) = LOWER(?)", [s]);
  return ci ? ci.breed : null;
}

/** Absolute paths for static + SPA (avoids sendFile NotFoundError on Windows / packaged apps). */
const PUBLIC_DIR = path.resolve(__dirname, "public");
const INDEX_HTML = path.join(PUBLIC_DIR, "index.html");

app.use(express.json());
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization");
  res.header("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  if (req.method === "OPTIONS") return res.sendStatus(200);
  return next();
});
/** Static files are registered after all API routes (see bottom of file) so /api/* always hits JSON routes first. */

app.use(async (req, res, next) => {
  if (!req.path.startsWith("/api") || req.path.startsWith("/api/vehicle/")) return next();
  const tenant = normalizeAppTenant(req.headers["x-app-instance"]);
  req.appTenant = tenant;
  try {
    await ensureTenantInitialized(tenant);
  } catch (error) {
    return next(error);
  }
  return tenantContext.run({ tenant }, async () => {
    try {
      if (!customFeedCatalogCache.has(tenant)) {
        await refreshCustomFeedCatalogCache();
      }
      await ensureCurrentBusinessMonth();
      next();
    } catch (err) {
      next(err);
    }
  });
});

function run(sql, params = []) {
  const database = ensureDb();
  return new Promise((resolve, reject) => {
    database.run(sql, params, function onRun(error) {
      if (error) reject(error);
      else resolve(this);
    });
  });
}

function get(sql, params = []) {
  const database = ensureDb();
  return new Promise((resolve, reject) => {
    database.get(sql, params, (error, row) => {
      if (error) reject(error);
      else resolve(row);
    });
  });
}

function all(sql, params = []) {
  const database = ensureDb();
  return new Promise((resolve, reject) => {
    database.all(sql, params, (error, rows) => {
      if (error) reject(error);
      else resolve(rows);
    });
  });
}

/** Inserts any missing rows for configured breeds (idempotent). Call after migrations and before reads. */
async function ensureChickenBreedsSeeded() {
  const breedSeedNow = new Date().toISOString();
  for (const b of loadChickenBreedsList()) {
    await run(
      `INSERT OR IGNORE INTO chicken_breeds (breed, buying_price, selling_price, profit_margin_per_chick, accumulated_profit, updated_at)
       VALUES (?, 0, 0, 0, 0, ?)`,
      [b, breedSeedNow]
    );
  }
}

async function ensureInventoryLotsSeeded() {
  const count = await get("SELECT COUNT(*) AS c FROM inventory_lots");
  if ((count?.c || 0) > 0) return;
  const now = new Date().toISOString();
  for (let i = 1; i <= 10; i++) {
    await run(
      "INSERT INTO inventory_lots (name, created_by, created_at, updated_at) VALUES (?, ?, ?, ?)",
      [`Lot ${i}`, "system", now, now]
    );
  }
}

function inventoryLotsTenantEnabled() {
  const t = activeTenant();
  return (
    t === "rose" ||
    t === "home-chickens" ||
    t === "nahah" ||
    t === "terry" ||
    t === "cess" ||
    t === "terry-and-cess" ||
    t === "maina-faith-cess" ||
    t === "shop"
  );
}

function parseLotIdParam(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0 || !Number.isInteger(n)) return null;
  return n;
}

async function resolveLotIdForRequest(req) {
  const raw = req.query?.lot_id ?? req.body?.lot_id;
  let lotId = parseLotIdParam(raw);
  if (!inventoryLotsTenantEnabled()) {
    return lotId || 1;
  }
  if (!lotId) return null;
  const lot = await get("SELECT id FROM inventory_lots WHERE id = ?", [lotId]);
  if (!lot) return null;
  return lotId;
}

const DEFAULT_METER_BILL_RECIPIENT_NAMES = ["Nahashon", "Nzuki"];

async function ensureMeterBillRecipientsSeeded() {
  const now = new Date().toISOString();
  for (const name of DEFAULT_METER_BILL_RECIPIENT_NAMES) {
    const existing = await get(
      "SELECT id FROM meter_bill_recipients WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1",
      [name]
    );
    if (existing?.id) continue;
    await run(
      "INSERT INTO meter_bill_recipients (name, created_by, created_at, updated_at) VALUES (?, ?, ?, ?)",
      [name, "system", now, now]
    );
  }
}

async function migrateMeterBillsRecipientIds() {
  const done = await get("SELECT value FROM app_meta WHERE key = ?", ["meter_bills_recipient_v1"]);
  if (done?.value === "1") return;
  const nzuki = await get("SELECT id FROM meter_bill_recipients WHERE LOWER(TRIM(name)) = 'nzuki' LIMIT 1");
  if (nzuki?.id) {
    for (const table of ["water_bills_entries", "electricity_bills_entries"]) {
      await run(`UPDATE ${table} SET recipient_id = ? WHERE LOWER(TRIM(bill_to)) = 'nzuki'`, [nzuki.id]).catch(() => {});
    }
  }
  await run(`INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)`, ["meter_bills_recipient_v1", "1"]);
}

function meterBillsTenantEnabled() {
  const t = activeTenant();
  return t === "water-bills" || t === "electricity-bills";
}

function parseRecipientIdParam(raw) {
  return parseLotIdParam(raw);
}

async function resolveMeterBillRecipientIdForRequest(req) {
  const raw = req.query?.recipient_id ?? req.body?.recipient_id;
  let recipientId = parseRecipientIdParam(raw);
  if (!meterBillsTenantEnabled()) {
    return recipientId || 1;
  }
  if (!recipientId) return null;
  const row = await get("SELECT id FROM meter_bill_recipients WHERE id = ?", [recipientId]);
  if (!row) return null;
  return recipientId;
}

async function migrateCarImportsConsigneeIds() {
  const tables = ["car_customer_deposits", "car_japan_deposits", "car_clearance_costs"];
  let orphanCount = 0;
  for (const table of tables) {
    try {
      const row = await get(`SELECT COUNT(*) AS c FROM ${table} WHERE consignee_id IS NULL OR consignee_id = 0`);
      orphanCount += Number(row?.c || 0);
    } catch (_err) {
      /* table may not exist yet on first boot */
    }
  }
  if (orphanCount <= 0) return;
  let consignee = await get("SELECT id FROM car_consignees ORDER BY id ASC LIMIT 1");
  if (!consignee) {
    const nowIso = new Date().toISOString();
    const result = await run(
      "INSERT INTO car_consignees (name, car_make_model, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      ["Default", "", "owner", nowIso, nowIso]
    );
    consignee = { id: result.lastID };
  }
  for (const table of tables) {
    await run(`UPDATE ${table} SET consignee_id = ? WHERE consignee_id IS NULL OR consignee_id = 0`, [
      consignee.id,
    ]).catch(() => {});
  }
}

async function resolveCarConsigneeIdForRequest(req) {
  const raw = req.query?.consignee_id ?? req.body?.consignee_id;
  const consigneeId = parseLotIdParam(raw);
  if (!consigneeId) return null;
  const row = await get("SELECT id FROM car_consignees WHERE id = ?", [consigneeId]);
  if (!row) return null;
  return consigneeId;
}

/** One-time: accumulated_profit = total profit from bags recorded as sold (historical sales Ã— current margin). */
async function migrateAccumulatedProfitFromSalesIfNeeded() {
  const row = await get("SELECT value FROM app_meta WHERE key = ?", ["accumulated_profit_v2"]);
  if (row?.value === "1") return;
  const invRows = await all("SELECT * FROM inventory");
  for (const inv of invRows) {
    const margin = Number(inv.profit_margin_per_bag) || 0;
    const sb = await get(
      `SELECT COALESCE(SUM(bags_sold), 0) AS t FROM sales_bags
       WHERE brand = ? AND feed_type = ? AND bag_size = ?
       AND (through_party IS NULL OR TRIM(COALESCE(through_party, '')) = '')`,
      [inv.brand, inv.feed_type, inv.bag_size]
    );
    const sk = await get(
      `SELECT COALESCE(SUM(bags_sold), 0) AS t FROM sales_kg
       WHERE brand = ? AND feed_type = ?`,
      [inv.brand, inv.feed_type]
    );
    const totalBagsSold = Number(sb.t) + Number(sk.t);
    const acc = totalBagsSold * margin;
    await run(`UPDATE inventory SET accumulated_profit = ? WHERE id = ?`, [acc, inv.id]);
  }
  await run(`INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)`, ["accumulated_profit_v2", "1"]);
}

/** Owner inventory lines must not carry margin_snap; profit is attributed only on staff sales. Idempotent. */
async function zeroOwnerChickenSaleMarginSnaps() {
  await run(
    `UPDATE chicken_sales SET margin_snap = 0
     WHERE created_by IN (SELECT username FROM users WHERE role = 'owner')`
  );
}

async function syncVehicleUsersFromEnv() {
  const admin = await get("SELECT id FROM vehicle_users WHERE role = ? ORDER BY id LIMIT 1", ["admin"]);
  if (admin) {
    const hash = await bcrypt.hash(VEHICLE_ADMIN_PASSWORD, 10);
    await run("UPDATE vehicle_users SET username = ?, full_name = ?, password_hash = ? WHERE id = ?", [
      VEHICLE_ADMIN_USERNAME,
      VEHICLE_ADMIN_FULL_NAME,
      hash,
      admin.id,
    ]);
  }
}

async function initDb() {
  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('owner','employee')),
      full_name TEXT NOT NULL
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS vehicle_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin','staff')),
      full_name TEXT NOT NULL
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS vehicle_kax_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      description TEXT NOT NULL,
      money_in REAL NOT NULL DEFAULT 0,
      money_out REAL NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      brand TEXT NOT NULL,
      feed_type TEXT NOT NULL,
      bag_size INTEGER NOT NULL,
      quantity_in_stock INTEGER NOT NULL,
      cost_price REAL NOT NULL,
      buying_price REAL NOT NULL,
      selling_price REAL NOT NULL,
      total_stock INTEGER NOT NULL,
      reorder_level INTEGER NOT NULL,
      created_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS sales_bags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      brand TEXT NOT NULL,
      feed_type TEXT NOT NULL,
      bag_size INTEGER NOT NULL,
      bags_sold INTEGER NOT NULL,
      price_per_bag REAL NOT NULL,
      total_amount REAL NOT NULL,
      created_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS sales_kg (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      brand TEXT NOT NULL,
      feed_type TEXT NOT NULL,
      bags_sold INTEGER NOT NULL DEFAULT 0,
      kg_sold REAL NOT NULL,
      price_per_kg REAL NOT NULL,
      total_amount REAL NOT NULL,
      created_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await run("ALTER TABLE sales_kg ADD COLUMN bags_sold INTEGER NOT NULL DEFAULT 0").catch(() => {});
  await run("ALTER TABLE sales_bags ADD COLUMN through_party TEXT").catch(() => {});
  await run("ALTER TABLE sales_bags ADD COLUMN pass_through_status TEXT").catch(() => {});
  await run("ALTER TABLE sales_bags ADD COLUMN created_at TEXT").catch(() => {});
  await run("ALTER TABLE sales_kg ADD COLUMN created_at TEXT").catch(() => {});
  await run(`UPDATE sales_bags SET created_at = updated_at WHERE created_at IS NULL OR created_at = ''`).catch(() => {});
  await run(`UPDATE sales_kg SET created_at = updated_at WHERE created_at IS NULL OR created_at = ''`).catch(() => {});
  await run("ALTER TABLE sales_kg ADD COLUMN bag_opened INTEGER NOT NULL DEFAULT 0").catch(() => {});
  await run("ALTER TABLE sales_kg ADD COLUMN retail_margin_per_kg REAL").catch(() => {});
  await run("ALTER TABLE sales_kg ADD COLUMN through_party TEXT").catch(() => {});

  await run(`
    CREATE TABLE IF NOT EXISTS retail_feed_pricing (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      brand TEXT NOT NULL,
      feed_type TEXT NOT NULL,
      bag_size INTEGER NOT NULL,
      price_per_kg REAL NOT NULL,
      profit_margin_per_kg REAL NOT NULL DEFAULT 0,
      accumulated_profit REAL NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(brand, feed_type)
    )
  `);
  await run("ALTER TABLE retail_feed_pricing ADD COLUMN weight_kg REAL").catch(() => {});

  await run(`
    CREATE TABLE IF NOT EXISTS chicken_sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      description TEXT NOT NULL,
      quantity_birds INTEGER NOT NULL,
      weight_kg REAL,
      unit_price REAL NOT NULL,
      total_amount REAL NOT NULL,
      created_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await run("ALTER TABLE chicken_sales ADD COLUMN created_at TEXT").catch(() => {});
  await run(`UPDATE chicken_sales SET created_at = updated_at WHERE created_at IS NULL OR created_at = ''`).catch(() => {});

  await run(`
    CREATE TABLE IF NOT EXISTS chicken_breeds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      breed TEXT NOT NULL UNIQUE,
      buying_price REAL NOT NULL DEFAULT 0,
      selling_price REAL NOT NULL DEFAULT 0,
      profit_margin_per_chick REAL NOT NULL DEFAULT 0,
      accumulated_profit REAL NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )
  `);
  await ensureChickenBreedsSeeded();
  await run("ALTER TABLE chicken_sales ADD COLUMN breed TEXT").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN margin_snap REAL").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN customer_name TEXT").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN customer_phone TEXT").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN money_paid REAL").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN payment_status TEXT").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN delivery_status TEXT").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN through_party TEXT").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN pass_through_status TEXT").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN feed_brand TEXT").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN feed_type TEXT").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN feed_bag_qty INTEGER").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN feed_line_total REAL").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN feed_brand2 TEXT").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN feed_type2 TEXT").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN feed_bag_qty2 INTEGER").catch(() => {});
  await run("ALTER TABLE chicken_sales ADD COLUMN feed_line_total2 REAL").catch(() => {});
  await run(
    "UPDATE chicken_sales SET delivery_status = 'delivered' WHERE (delivery_status IS NULL OR TRIM(COALESCE(delivery_status, '')) = '') AND LOWER(TRIM(COALESCE(payment_status, ''))) = 'delivered'"
  ).catch(() => {});
  await run(
    "UPDATE chicken_sales SET payment_status = 'delivered' WHERE LOWER(TRIM(COALESCE(payment_status, ''))) = 'cleared'"
  ).catch(() => {});

  await run("ALTER TABLE inventory ADD COLUMN profit_margin_per_bag REAL NOT NULL DEFAULT 0").catch(() => {});
  await run("ALTER TABLE inventory ADD COLUMN accumulated_profit REAL NOT NULL DEFAULT 0").catch(() => {});
  await run("ALTER TABLE inventory ADD COLUMN accumulated_bags INTEGER NOT NULL DEFAULT 0").catch(() => {});
  await run("ALTER TABLE inventory ADD COLUMN bags_bought INTEGER NOT NULL DEFAULT 0").catch(() => {});

  await run(`
    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS feeders_drinkers_inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      item_name TEXT NOT NULL,
      item_type TEXT NOT NULL CHECK(item_type IN ('feeder','drinker')),
      capacity_liters REAL,
      quantity_in_stock INTEGER NOT NULL,
      accumulated_stock INTEGER NOT NULL DEFAULT 0,
      buying_price REAL NOT NULL,
      selling_price REAL NOT NULL,
      profit_margin REAL NOT NULL DEFAULT 0,
      accumulated_profit REAL NOT NULL DEFAULT 0,
      reorder_level INTEGER NOT NULL,
      created_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS medicaments_inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      item_name TEXT NOT NULL,
      quantity_in_stock INTEGER NOT NULL,
      accumulated_stock INTEGER NOT NULL DEFAULT 0,
      buying_price REAL NOT NULL,
      selling_price REAL NOT NULL,
      profit_margin REAL NOT NULL DEFAULT 0,
      accumulated_profit REAL NOT NULL DEFAULT 0,
      reorder_level INTEGER NOT NULL,
      created_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await run("ALTER TABLE feeders_drinkers_inventory ADD COLUMN profit_margin REAL NOT NULL DEFAULT 0").catch(() => {});
  await run("ALTER TABLE feeders_drinkers_inventory ADD COLUMN accumulated_stock INTEGER NOT NULL DEFAULT 0").catch(() => {});
  await run("ALTER TABLE feeders_drinkers_inventory ADD COLUMN accumulated_profit REAL NOT NULL DEFAULT 0").catch(() => {});
  await run("ALTER TABLE medicaments_inventory ADD COLUMN profit_margin REAL NOT NULL DEFAULT 0").catch(() => {});
  await run("ALTER TABLE medicaments_inventory ADD COLUMN accumulated_stock INTEGER NOT NULL DEFAULT 0").catch(() => {});
  await run("ALTER TABLE medicaments_inventory ADD COLUMN accumulated_profit REAL NOT NULL DEFAULT 0").catch(() => {});
  await run(
    "UPDATE feeders_drinkers_inventory SET accumulated_stock = quantity_in_stock WHERE COALESCE(accumulated_stock, 0) = 0"
  ).catch(() => {});
  await run(
    "UPDATE feeders_drinkers_inventory SET item_name = ? WHERE item_name = ?",
    ["Drinker 3.5L", "Drinker 5L"]
  ).catch(() => {});
  await run("ALTER TABLE feeders_drinkers_sales ADD COLUMN through_party TEXT").catch(() => {});
  await run("ALTER TABLE feeders_drinkers_sales ADD COLUMN pass_through_status TEXT").catch(() => {});
  await run(
    "UPDATE feeders_drinkers_sales SET item_name = ? WHERE item_name = ?",
    ["Drinker 3.5L", "Drinker 5L"]
  ).catch(() => {});
  await run(
    "UPDATE feeders_drinkers_inventory SET item_name = ?, capacity_liters = ? WHERE item_name = ?",
    ["Drinker 1.5L", 1.5, "Drinker 1L"]
  ).catch(() => {});
  await run(
    "UPDATE feeders_drinkers_sales SET item_name = ? WHERE item_name = ?",
    ["Drinker 1.5L", "Drinker 1L"]
  ).catch(() => {});
  await run(
    "UPDATE medicaments_inventory SET accumulated_stock = quantity_in_stock WHERE COALESCE(accumulated_stock, 0) = 0"
  ).catch(() => {});
  await run("ALTER TABLE medicaments_sales ADD COLUMN through_party TEXT").catch(() => {});
  await run("ALTER TABLE medicaments_sales ADD COLUMN pass_through_status TEXT").catch(() => {});

  await run(`
    CREATE TABLE IF NOT EXISTS feeders_drinkers_sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      item_name TEXT NOT NULL,
      quantity_sold INTEGER NOT NULL,
      price_per_item REAL NOT NULL,
      total_amount REAL NOT NULL,
      through_party TEXT,
      pass_through_status TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await migrateFeedersDrinkersInventorySyncIfNeeded();
  await run(`
    CREATE TABLE IF NOT EXISTS medicaments_sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      item_name TEXT NOT NULL,
      quantity_sold INTEGER NOT NULL,
      price_per_item REAL NOT NULL,
      total_amount REAL NOT NULL,
      through_party TEXT,
      pass_through_status TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS gas_inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      size_kg REAL NOT NULL,
      quantity_in_stock INTEGER NOT NULL,
      accumulated_stock INTEGER NOT NULL DEFAULT 0,
      buying_price REAL NOT NULL,
      selling_price REAL NOT NULL,
      profit_margin REAL NOT NULL DEFAULT 0,
      accumulated_profit REAL NOT NULL DEFAULT 0,
      reorder_level INTEGER NOT NULL,
      created_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS gas_sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      size_kg REAL NOT NULL,
      quantity_sold INTEGER NOT NULL,
      price_per_item REAL NOT NULL,
      total_amount REAL NOT NULL,
      through_party TEXT,
      pass_through_status TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await run(
    "UPDATE gas_inventory SET accumulated_stock = quantity_in_stock WHERE COALESCE(accumulated_stock, 0) = 0"
  ).catch(() => {});
  await run("ALTER TABLE gas_sales ADD COLUMN through_party TEXT").catch(() => {});
  await run("ALTER TABLE gas_sales ADD COLUMN pass_through_status TEXT").catch(() => {});

  await run(`
    CREATE TABLE IF NOT EXISTS employee_expenditure (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      description TEXT NOT NULL,
      money_out REAL NOT NULL,
      total REAL NOT NULL,
      category TEXT NOT NULL DEFAULT 'Other',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await run("ALTER TABLE employee_expenditure ADD COLUMN category TEXT NOT NULL DEFAULT 'Other'").catch(() => {});

  await run(`
    CREATE TABLE IF NOT EXISTS rose_inventory_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      description TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit_price REAL NOT NULL,
      money_in REAL NOT NULL,
      money_out REAL NOT NULL,
      mortality REAL NOT NULL,
      sale_via TEXT NOT NULL DEFAULT 'Shop',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await run("ALTER TABLE rose_inventory_entries ADD COLUMN sale_via TEXT NOT NULL DEFAULT 'Shop'").catch(() => {});
  await run(`
    CREATE TABLE IF NOT EXISTS nahashon_accounts_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      description TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit_price REAL NOT NULL,
      money_in REAL NOT NULL,
      money_out REAL NOT NULL,
      mortality REAL NOT NULL,
      sale_via TEXT NOT NULL DEFAULT 'Shop',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await run("ALTER TABLE nahashon_accounts_entries ADD COLUMN sale_via TEXT NOT NULL DEFAULT 'Shop'").catch(() => {});

  await run(`
    CREATE TABLE IF NOT EXISTS cess_accounts_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      description TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit_price REAL NOT NULL,
      money_in REAL NOT NULL,
      money_out REAL NOT NULL,
      mortality REAL NOT NULL,
      sale_via TEXT NOT NULL DEFAULT 'Shop',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await run("ALTER TABLE cess_accounts_entries ADD COLUMN sale_via TEXT NOT NULL DEFAULT 'Shop'").catch(() => {});

  await run(`
    CREATE TABLE IF NOT EXISTS custom_catalog_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      item_type TEXT NOT NULL DEFAULT 'feeder',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS custom_feed_catalog (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      brand TEXT NOT NULL,
      feed_type TEXT NOT NULL,
      bag_size REAL NOT NULL,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS faith_expenses_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      description TEXT NOT NULL,
      money_out REAL NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS faith_sales_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      num_chickens REAL NOT NULL DEFAULT 0,
      price_per_chicken REAL NOT NULL DEFAULT 450,
      description TEXT NOT NULL DEFAULT '',
      total_amount REAL NOT NULL DEFAULT 0,
      amount_paid REAL NOT NULL DEFAULT 0,
      amount_balance REAL NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS inventory_lots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  for (const table of [
    "rose_inventory_entries",
    "nahashon_accounts_entries",
    "faith_expenses_entries",
    "faith_sales_entries",
  ]) {
    await run(`ALTER TABLE ${table} ADD COLUMN lot_id INTEGER NOT NULL DEFAULT 1`).catch(() => {});
  }
  await ensureInventoryLotsSeeded();

  await run(`
    CREATE TABLE IF NOT EXISTS water_bills_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      date_from TEXT NOT NULL DEFAULT '',
      date_to TEXT NOT NULL DEFAULT '',
      bill_to TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      current_meter_reading REAL NOT NULL DEFAULT 0,
      previous_meter_reading REAL NOT NULL DEFAULT 0,
      units_used REAL NOT NULL DEFAULT 0,
      direct_water_pumping REAL NOT NULL DEFAULT 0,
      price_per_m3 REAL NOT NULL DEFAULT 0,
      current_billing REAL NOT NULL DEFAULT 0,
      balance REAL NOT NULL DEFAULT 0,
      total_billing REAL NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS electricity_bills_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      date_from TEXT NOT NULL DEFAULT '',
      date_to TEXT NOT NULL DEFAULT '',
      bill_to TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      current_meter_reading REAL NOT NULL DEFAULT 0,
      previous_meter_reading REAL NOT NULL DEFAULT 0,
      units_used REAL NOT NULL DEFAULT 0,
      price_per_m3 REAL NOT NULL DEFAULT 0,
      current_billing REAL NOT NULL DEFAULT 0,
      balance REAL NOT NULL DEFAULT 0,
      total_billing REAL NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  for (const table of ["water_bills_entries", "electricity_bills_entries"]) {
    await run(`ALTER TABLE ${table} ADD COLUMN current_meter_reading REAL NOT NULL DEFAULT 0`).catch(() => {});
    await run(`ALTER TABLE ${table} ADD COLUMN previous_meter_reading REAL NOT NULL DEFAULT 0`).catch(() => {});
    await run(`ALTER TABLE ${table} ADD COLUMN units_used REAL NOT NULL DEFAULT 0`).catch(() => {});
    await run(`ALTER TABLE ${table} ADD COLUMN price_per_m3 REAL NOT NULL DEFAULT 0`).catch(() => {});
    await run(`ALTER TABLE ${table} ADD COLUMN current_billing REAL NOT NULL DEFAULT 0`).catch(() => {});
    await run(`ALTER TABLE ${table} ADD COLUMN balance REAL NOT NULL DEFAULT 0`).catch(() => {});
    await run(`ALTER TABLE ${table} ADD COLUMN total_billing REAL NOT NULL DEFAULT 0`).catch(() => {});
    await run(`ALTER TABLE ${table} ADD COLUMN date_from TEXT NOT NULL DEFAULT ''`).catch(() => {});
    await run(`ALTER TABLE ${table} ADD COLUMN date_to TEXT NOT NULL DEFAULT ''`).catch(() => {});
    await run(`ALTER TABLE ${table} ADD COLUMN bill_to TEXT NOT NULL DEFAULT ''`).catch(() => {});
    await run(`ALTER TABLE ${table} ADD COLUMN recipient_id INTEGER NOT NULL DEFAULT 1`).catch(() => {});
  }
  await run(`ALTER TABLE electricity_bills_entries ADD COLUMN money_paid REAL NOT NULL DEFAULT 0`).catch(() => {});
  await run(`ALTER TABLE electricity_bills_entries ADD COLUMN overpayment_cf REAL NOT NULL DEFAULT 0`).catch(() => {});
  await run(`ALTER TABLE water_bills_entries ADD COLUMN direct_water_pumping REAL NOT NULL DEFAULT 0`).catch(() => {});
  await run(`ALTER TABLE water_bills_entries ADD COLUMN money_paid REAL NOT NULL DEFAULT 0`).catch(() => {});
  await run(`ALTER TABLE water_bills_entries ADD COLUMN overpayment_cf REAL NOT NULL DEFAULT 0`).catch(() => {});

  await run(`
    CREATE TABLE IF NOT EXISTS meter_bill_recipients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await ensureMeterBillRecipientsSeeded();
  await migrateMeterBillsRecipientIds();

  await run(`
    CREATE TABLE IF NOT EXISTS hadifa_accounts_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      description TEXT NOT NULL,
      quantity REAL NOT NULL DEFAULT 0,
      unit_price REAL NOT NULL DEFAULT 0,
      money_in REAL NOT NULL DEFAULT 0,
      money_out REAL NOT NULL DEFAULT 0,
      sale_via TEXT NOT NULL DEFAULT 'Shop',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS credit_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      created_by TEXT NOT NULL DEFAULT 'owner',
      created_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS credit_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      quantity REAL NOT NULL DEFAULT 0,
      unit_price REAL NOT NULL DEFAULT 0,
      money_in REAL NOT NULL DEFAULT 0,
      money_out REAL NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  /* Seed: if credit_accounts is empty and this is the ufaray tenant, create "Hadifa" and migrate any existing hadifa_accounts_entries */
  if (activeTenant() === "ufaray") {
    const creditAccCount = await get("SELECT COUNT(*) AS n FROM credit_accounts");
    if (!creditAccCount || creditAccCount.n === 0) {
      const nowIso = new Date().toISOString();
      await run(`INSERT INTO credit_accounts (name, created_by, created_at) VALUES (?, ?, ?)`, ["Hadifa", "owner", nowIso]);
      const hadifahRows = await all("SELECT * FROM hadifa_accounts_entries ORDER BY id ASC");
      for (const r of hadifahRows) {
        await run(
          `INSERT INTO credit_entries (account_id, date, description, quantity, unit_price, money_in, money_out, created_by, created_at, updated_at)
           VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [r.date, r.description || "", r.quantity || 0, r.unit_price || 0, r.money_in || 0, r.money_out || 0, r.created_by || "owner", r.created_at || nowIso, r.updated_at || nowIso]
        );
      }
    }
  }

  await run(`
    CREATE TABLE IF NOT EXISTS autogas_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      amount_usd REAL NOT NULL DEFAULT 0,
      amount_ksh REAL NOT NULL DEFAULT 0,
      china_tracking_no TEXT NOT NULL DEFAULT '',
      kit_tracking_no TEXT NOT NULL DEFAULT '',
      cylinder_tracking_no TEXT NOT NULL DEFAULT '',
      lpg_diagnosis_cable_tracking_no TEXT NOT NULL DEFAULT '',
      kenya_waybill TEXT NOT NULL DEFAULT '',
      container_details TEXT NOT NULL DEFAULT '',
      expected_cbm REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await run("ALTER TABLE autogas_entries ADD COLUMN kit_tracking_no TEXT NOT NULL DEFAULT ''").catch(() => {});
  await run("ALTER TABLE autogas_entries ADD COLUMN cylinder_tracking_no TEXT NOT NULL DEFAULT ''").catch(() => {});
  await run("ALTER TABLE autogas_entries ADD COLUMN lpg_diagnosis_cable_tracking_no TEXT NOT NULL DEFAULT ''").catch(() => {});
  await run("ALTER TABLE autogas_entries ADD COLUMN kenya_waybill TEXT NOT NULL DEFAULT ''").catch(() => {});
  await run("ALTER TABLE autogas_entries ADD COLUMN container_details TEXT NOT NULL DEFAULT ''").catch(() => {});
  await run("ALTER TABLE autogas_entries ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'").catch(() => {});
  await run(
    `UPDATE autogas_entries
     SET kit_tracking_no = china_tracking_no
     WHERE TRIM(COALESCE(kit_tracking_no, '')) = ''
       AND TRIM(COALESCE(china_tracking_no, '')) != ''`
  ).catch(() => {});

  await run(`
    CREATE TABLE IF NOT EXISTS pigs_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      lot_no TEXT NOT NULL DEFAULT '',
      num_pigs INTEGER NOT NULL DEFAULT 0,
      description TEXT NOT NULL DEFAULT '',
      money_in REAL NOT NULL DEFAULT 0,
      money_out REAL NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS spark_plugs_inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL DEFAULT '',
      make TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      model_code TEXT NOT NULL DEFAULT '',
      model_yr_range TEXT NOT NULL DEFAULT '',
      number_of_plugs INTEGER NOT NULL DEFAULT 0,
      plug_set_quantity INTEGER NOT NULL DEFAULT 0,
      part_number TEXT NOT NULL DEFAULT '',
      masuma_part_no TEXT NOT NULL DEFAULT '',
      buying_price REAL NOT NULL DEFAULT 0,
      selling_price REAL NOT NULL DEFAULT 0,
      extra_info TEXT NOT NULL DEFAULT '',
      sold INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await run("ALTER TABLE spark_plugs_inventory ADD COLUMN date TEXT NOT NULL DEFAULT ''").catch(() => {});
  await run("ALTER TABLE spark_plugs_inventory ADD COLUMN model_yr_range TEXT NOT NULL DEFAULT ''").catch(() => {});
  await run("ALTER TABLE spark_plugs_inventory ADD COLUMN masuma_part_no TEXT NOT NULL DEFAULT ''").catch(() => {});
  await run("ALTER TABLE spark_plugs_inventory ADD COLUMN buying_price REAL NOT NULL DEFAULT 0").catch(() => {});
  await run("ALTER TABLE spark_plugs_inventory ADD COLUMN selling_price REAL NOT NULL DEFAULT 0").catch(() => {});
  await run("ALTER TABLE spark_plugs_inventory ADD COLUMN extra_info TEXT NOT NULL DEFAULT ''").catch(() => {});
  await run("ALTER TABLE spark_plugs_inventory ADD COLUMN plug_set_quantity INTEGER NOT NULL DEFAULT 0").catch(() => {});

  await run(`
    CREATE TABLE IF NOT EXISTS weigh_bridge_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      qty REAL NOT NULL DEFAULT 0,
      amount REAL NOT NULL DEFAULT 0,
      ufaray REAL NOT NULL DEFAULT 0,
      ufaray_ksh REAL NOT NULL DEFAULT 0,
      amana REAL NOT NULL DEFAULT 0,
      amana_ksh REAL NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS weigh_bridge_withdrawals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL UNIQUE,
      amount REAL NOT NULL DEFAULT 2000,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS car_consignees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      car_make_model TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS car_customer_deposits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      total_amount REAL NOT NULL DEFAULT 0,
      amount_paid REAL NOT NULL DEFAULT 0,
      unpaid_balance REAL NOT NULL DEFAULT 0,
      consignee_id INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS car_japan_deposits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      total_amount REAL NOT NULL DEFAULT 0,
      amount_paid REAL NOT NULL DEFAULT 0,
      unpaid_balance REAL NOT NULL DEFAULT 0,
      consignee_id INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS car_clearance_costs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL DEFAULT 0,
      consignee_id INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  await run(`ALTER TABLE car_customer_deposits ADD COLUMN consignee_id INTEGER NOT NULL DEFAULT 0`).catch(() => {});
  await run(`ALTER TABLE car_japan_deposits ADD COLUMN consignee_id INTEGER NOT NULL DEFAULT 0`).catch(() => {});
  await run(`ALTER TABLE car_clearance_costs ADD COLUMN consignee_id INTEGER NOT NULL DEFAULT 0`).catch(() => {});
  await migrateCarImportsConsigneeIds();

  await run(`
    CREATE TABLE IF NOT EXISTS monthly_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month_key TEXT NOT NULL UNIQUE,
      month_label TEXT NOT NULL,
      combined_profit REAL NOT NULL DEFAULT 0,
      expenditure REAL NOT NULL DEFAULT 0,
      balance REAL NOT NULL DEFAULT 0,
      closed_at TEXT NOT NULL,
      created_by TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS loan_repayments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month_key TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  const accBagsMigrated = await get("SELECT value FROM app_meta WHERE key = ?", ["accumulated_bags_v1"]);
  if (!accBagsMigrated || accBagsMigrated.value !== "1") {
    await run(`UPDATE inventory SET accumulated_bags = quantity_in_stock`);
    await run(`INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)`, ["accumulated_bags_v1", "1"]);
  }

  const ufarayStockFixV1 = await get("SELECT value FROM app_meta WHERE key = ?", ["ufaray_stock_fix_v1"]);
  if (!ufarayStockFixV1 || ufarayStockFixV1.value !== "1") {
    const passRows = await all(
      `SELECT brand, feed_type, bag_size, COALESCE(SUM(bags_sold), 0) AS t
       FROM sales_bags
       WHERE through_party IS NOT NULL AND TRIM(COALESCE(through_party, '')) <> ''
       GROUP BY brand, feed_type, bag_size`
    );
    const passMap = new Map();
    for (const r of passRows) {
      passMap.set(inventoryProfitKey(r.brand, r.feed_type, r.bag_size), Number(r.t) || 0);
    }
    const invRows = await all("SELECT id, brand, feed_type, bag_size, quantity_in_stock, COALESCE(accumulated_bags, 0) AS accumulated_bags FROM inventory");
    for (const row of invRows) {
      const key = inventoryProfitKey(row.brand, row.feed_type, row.bag_size);
      const pass = Number(passMap.get(key) || 0);
      const qty = Math.max(0, Number(row.quantity_in_stock || 0));
      let acc = Math.max(0, Number(row.accumulated_bags || 0), qty);
      const soldAccounted = Math.max(0, acc - qty);
      const missingPassDeduction = Math.max(0, pass - soldAccounted);
      const nextQty = Math.max(0, qty - missingPassDeduction);
      acc = Math.max(acc, nextQty);
      if (nextQty !== qty || acc !== Number(row.accumulated_bags || 0)) {
        await run(
          "UPDATE inventory SET quantity_in_stock = ?, total_stock = ?, accumulated_bags = ?, updated_at = ? WHERE id = ?",
          [nextQty, nextQty * Number(row.bag_size || 0), acc, new Date().toISOString(), row.id]
        );
      }
    }
    await run(`INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)`, ["ufaray_stock_fix_v1", "1"]);
  }

  const salesKgStockFixV2 = await get("SELECT value FROM app_meta WHERE key = ?", ["sales_kg_stock_fix_v2"]);
  if (!salesKgStockFixV2 || salesKgStockFixV2.value !== "1") {
    const wmFix = await getRetailWeightKgByKeyMap();
    const allSkFix = await all("SELECT * FROM sales_kg");
    const groupsFix = new Map();
    for (const r of allSkFix) {
      const bk = resolveBrandKey(r.brand);
      const key = `${bk}|${normalizeFeedType(r.feed_type)}`;
      if (!groupsFix.has(key)) groupsFix.set(key, []);
      groupsFix.get(key).push(r);
    }
    for (const [, productRows] of groupsFix) {
      if (!productRows.length) continue;
      const bk = resolveBrandKey(productRows[0].brand);
      const feedType = productRows[0].feed_type;
      const catalogSize = catalogBagSizeForFeed(bk, feedType);
      const expected = totalBagsOpenedFromKgSalesChronological(productRows, wmFix);
      const legacy = totalBagsDeductedLegacyDailyFloor(productRows, catalogSize);
      const missing = expected - legacy;
      if (missing > 0) {
        try {
          await adjustInventoryBags({
            brand: bk,
            feedType,
            bagSize: catalogSize,
            deltaBags: -missing,
            recordProfit: false,
          });
        } catch (_err) {
          // skip if no matching inventory
        }
      }
    }
    await run(`INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)`, ["sales_kg_stock_fix_v2", "1"]);
  }

  const salesKgStockFixV3 = await get("SELECT value FROM app_meta WHERE key = ?", ["sales_kg_stock_fix_v3"]);
  if (!salesKgStockFixV3 || salesKgStockFixV3.value !== "1") {
    const wmFix3 = await getRetailWeightKgByKeyMap();
    const allSkFix3 = await all("SELECT * FROM sales_kg");
    const groupsFix3 = new Map();
    for (const r of allSkFix3) {
      const bk = resolveBrandKey(r.brand);
      const key = `${bk}|${normalizeFeedType(r.feed_type)}`;
      if (!groupsFix3.has(key)) groupsFix3.set(key, []);
      groupsFix3.get(key).push(r);
    }
    for (const [, productRows] of groupsFix3) {
      if (!productRows.length) continue;
      const bk = resolveBrandKey(productRows[0].brand);
      const feedType = productRows[0].feed_type;
      const catalogSize = catalogBagSizeForFeed(bk, feedType);
      const shouldDeduct = totalBagsCompletedFromKgSalesChronological(productRows, wmFix3);
      const deductedAsOpens = totalBagsOpenedFromKgSalesChronological(productRows, wmFix3);
      const correction = shouldDeduct - deductedAsOpens;
      if (correction !== 0) {
        try {
          await adjustInventoryBags({
            brand: bk,
            feedType,
            bagSize: catalogSize,
            deltaBags: -correction,
            recordProfit: false,
          });
        } catch (_err) {
          // skip if no matching inventory
        }
      }
    }
    await run(`INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)`, ["sales_kg_stock_fix_v3", "1"]);
  }

  // v4: inventory follows bags opened (not bags completed). Deduct any still-open bags
  // that v3 left in stock so finishing remaining kg no longer requires a stock check.
  const salesKgStockFixV4 = await get("SELECT value FROM app_meta WHERE key = ?", ["sales_kg_stock_fix_v4"]);
  if (!salesKgStockFixV4 || salesKgStockFixV4.value !== "1") {
    const wmFix4 = await getRetailWeightKgByKeyMap();
    const allSkFix4 = await all("SELECT * FROM sales_kg");
    const groupsFix4 = new Map();
    for (const r of allSkFix4) {
      const bk = resolveBrandKey(r.brand);
      const key = `${bk}|${normalizeFeedType(r.feed_type)}`;
      if (!groupsFix4.has(key)) groupsFix4.set(key, []);
      groupsFix4.get(key).push(r);
    }
    for (const [, productRows] of groupsFix4) {
      if (!productRows.length) continue;
      const bk = resolveBrandKey(productRows[0].brand);
      const feedType = productRows[0].feed_type;
      const catalogSize = catalogBagSizeForFeed(bk, feedType);
      const opened = totalBagsOpenedFromKgSalesChronological(productRows, wmFix4);
      const completed = totalBagsCompletedFromKgSalesChronological(productRows, wmFix4);
      const extraOpen = opened - completed;
      if (extraOpen > 0) {
        try {
          await adjustInventoryBags({
            brand: bk,
            feedType,
            bagSize: catalogSize,
            deltaBags: -extraOpen,
            recordProfit: false,
          });
        } catch (_err) {
          // skip if no matching inventory / not enough stock for the open bag
        }
      }
    }
    await run(`INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)`, ["sales_kg_stock_fix_v4", "1"]);
  }

  const dolaLayersRenamed = await get("SELECT value FROM app_meta WHERE key = ?", ["dola_layers_feed_types_v1"]);
  if (!dolaLayersRenamed || dolaLayersRenamed.value !== "1") {
    const dolaBrand = "Dola Feeds";
    const tables = ["inventory", "sales_bags", "sales_kg", "retail_feed_pricing"];
    for (const t of tables) {
      await run(
        `UPDATE ${t} SET feed_type = ? WHERE brand = ? AND bag_size = 10 AND LOWER(TRIM(feed_type)) = 'layers'`,
        ["Layers 10kg", dolaBrand]
      ).catch(() => {});
      await run(
        `UPDATE ${t} SET feed_type = ? WHERE brand = ? AND bag_size = 20 AND LOWER(TRIM(feed_type)) = 'layers bag'`,
        ["Layers 20kg", dolaBrand]
      ).catch(() => {});
    }
    await run(`INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)`, ["dola_layers_feed_types_v1", "1"]);
  }

  await migrateAccumulatedProfitFromSalesIfNeeded();

  const anyUser = await get("SELECT id FROM users LIMIT 1");
  const login = tenantLoginEnv(activeTenant());
  const ownerOnly = Boolean(login.ownerOnly);
  if (!anyUser) {
    if (!ownerOnly && login.owner.username.toLowerCase() === login.employee.username.toLowerCase()) {
      throw new Error(
        `${login.tenant.toUpperCase()}: owner and staff usernames must differ. Fix your .env and restart.`
      );
    }
    const hasWeakPassword = ownerOnly
      ? login.owner.password.length < 8
      : login.owner.password.length < 8 || login.employee.password.length < 8;
    if (hasWeakPassword) {
      // eslint-disable-next-line no-console
      console.warn(
        `[${login.tenant}] ${login.sourceLabel} passwords should be at least 8 characters. Using configured values anyway.`
      );
    }
    const ownerHash = await bcrypt.hash(login.owner.password, 10);
    await run(
      "INSERT INTO users (username, password_hash, role, full_name) VALUES (?,?,?,?)",
      [login.owner.username, ownerHash, "owner", login.owner.fullName]
    );
    if (!ownerOnly) {
      const employeeHash = await bcrypt.hash(login.employee.password, 10);
      await run(
        "INSERT INTO users (username, password_hash, role, full_name) VALUES (?,?,?,?)",
        [login.employee.username, employeeHash, "employee", login.employee.fullName]
      );
    }
    // eslint-disable-next-line no-console
    console.log(
      ownerOnly
        ? `[${login.tenant}] Created default owner user: â€œ${login.owner.username}â€. This tenant is owner-only. Set ${login.sourceLabel} in .env for your own credentials.`
        : `[${login.tenant}] Created default users: owner â€œ${login.owner.username}â€, staff â€œ${login.employee.username}â€. Set ${login.sourceLabel} in .env for your own credentials.`
    );
  } else {
    await syncLoginUsersFromEnv(login);
  }
  if (ownerOnly) {
    // Enforce owner-only access for this tenant even if legacy employee rows exist.
    await run("DELETE FROM users WHERE role = 'employee'");
  }
  const anyVehicleUser = await get("SELECT id FROM vehicle_users LIMIT 1");
  if (!anyVehicleUser) {
    const adminHash = await bcrypt.hash(VEHICLE_ADMIN_PASSWORD, 10);
    await run(
      "INSERT INTO vehicle_users (username, password_hash, role, full_name) VALUES (?,?,?,?)",
      [VEHICLE_ADMIN_USERNAME, adminHash, "admin", VEHICLE_ADMIN_FULL_NAME]
    );
  } else {
    await syncVehicleUsersFromEnv();
  }
  await run("DELETE FROM vehicle_users WHERE role = 'staff'");
  await zeroOwnerChickenSaleMarginSnaps();
  await migrateChickenBreedAccumulatedProfitClearedOnlyV1();
  await ensureCurrentBusinessMonth().catch((err) => {
    // eslint-disable-next-line no-console
    console.error(`[${activeTenant()}] Business month rollover failed:`, err);
  });
}

/** One-time: align per-breed accumulated_profit with delivered/cleared staff sales only (pending no longer counts). */
async function migrateChickenBreedAccumulatedProfitClearedOnlyV1() {
  await run(
    `CREATE TABLE IF NOT EXISTS app_migrations (id TEXT PRIMARY KEY)`
  ).catch(() => {});
  const done = await get("SELECT id FROM app_migrations WHERE id = ?", ["chicken_profit_cleared_only_v1"]);
  if (done) return;
  const clearedCond = `LOWER(TRIM(COALESCE(cs.payment_status, 'pending'))) IN ('delivered','cleared')`;
  const breeds = await all("SELECT breed FROM chicken_breeds");
  const nowIso = new Date().toISOString();
  for (const { breed } of breeds) {
    const sumRow = await get(
      `SELECT COALESCE(SUM(cs.quantity_birds * COALESCE(cs.margin_snap, 0)), 0) AS s
       FROM chicken_sales cs
       INNER JOIN users u ON u.username = cs.created_by AND u.role = 'employee'
       WHERE cs.breed = ? AND ${clearedCond}`,
      [breed]
    );
    const sum = Number(sumRow?.s) || 0;
    await run(`UPDATE chicken_breeds SET accumulated_profit = ?, updated_at = ? WHERE breed = ?`, [
      sum,
      nowIso,
      breed,
    ]);
  }
  await run("INSERT INTO app_migrations (id) VALUES (?)", ["chicken_profit_cleared_only_v1"]);
}

const CREATED_BY_TABLES = [
  "inventory",
  "sales_bags",
  "sales_kg",
  "retail_feed_pricing",
  "chicken_sales",
  "gas_inventory",
  "gas_sales",
  "employee_expenditure",
  "faith_expenses_entries",
  "faith_sales_entries",
];

async function renameCreatedByEverywhere(oldName, newName) {
  if (!oldName || !newName || oldName === newName) return;
  for (const t of CREATED_BY_TABLES) {
    await run(`UPDATE ${t} SET created_by = ? WHERE created_by = ?`, [newName, oldName]);
  }
}

/** Sync .env into existing DB rows by role (owner / employee), including username renames from legacy defaults. */
async function syncLoginUsersFromEnv(login) {
  const owner = await get("SELECT id, username FROM users WHERE role = ? ORDER BY id LIMIT 1", ["owner"]);
  if (owner) {
    await renameCreatedByEverywhere(owner.username, login.owner.username);
    const hash = await bcrypt.hash(login.owner.password, 10);
    await run("UPDATE users SET username = ?, full_name = ?, password_hash = ? WHERE id = ?", [
      login.owner.username,
      login.owner.fullName,
      hash,
      owner.id,
    ]);
  }
  const employee = await get("SELECT id, username FROM users WHERE role = ? ORDER BY id LIMIT 1", ["employee"]);
  if (employee && !login.ownerOnly) {
    await renameCreatedByEverywhere(employee.username, login.employee.username);
    const hash = await bcrypt.hash(login.employee.password, 10);
    await run("UPDATE users SET username = ?, full_name = ?, password_hash = ? WHERE id = ?", [
      login.employee.username,
      login.employee.fullName,
      hash,
      employee.id,
    ]);
  }
}

function auth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Unauthorized" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    return next();
  } catch (_error) {
    return res.status(401).json({ error: "Invalid token" });
  }
}

function vehicleAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Unauthorized" });
  try {
    req.vehicleUser = jwt.verify(token, JWT_SECRET);
    if (req.vehicleUser?.module !== "vehicle") {
      return res.status(403).json({ error: "Forbidden" });
    }
    return next();
  } catch (_error) {
    return res.status(401).json({ error: "Invalid token" });
  }
}

function allowRoles(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    return next();
  };
}

function validateFeed(brand, feedType, bagSize) {
  const catalog = catalogForActiveTenant();
  const brandKey =
    Object.keys(catalog).find((b) => normalizeBrand(b) === normalizeBrand(brand)) || resolveBrandKey(brand);
  const items = catalog[brandKey];
  if (!items) return false;
  return items.some((i) => normalizeFeedType(i.type) === normalizeFeedType(feedType) && i.bagSize === Number(bagSize));
}

function isTerryCessOrShopTenant() {
  const t = activeTenant();
  return (
    t === "terry" ||
    t === "cess" ||
    t === "terry-and-cess" ||
    t === "maina-faith-cess" ||
    t === "shop"
  );
}

/** Static / built-in feed catalog for the active tenant (no custom DB brands). */
function baseCatalogForActiveTenant() {
  if (!isTerryCessOrShopTenant()) return feedCatalog;
  const sigmaKey = Object.keys(feedCatalog).find((b) => normalizeBrand(b) === normalizeBrand("Sigma"));
  if (!sigmaKey) return {};
  const sigmaItems = (feedCatalog[sigmaKey] || []).filter((i) => {
    const ft = normalizeFeedType(i.type);
    return ft === normalizeFeedType("Starter") || ft === normalizeFeedType("Finisher");
  });
  return { [sigmaKey]: sigmaItems };
}

/** tenantId -> custom feed rows from DB */
const customFeedCatalogCache = new Map();

async function loadCustomFeedCatalogRows() {
  try {
    return await all(
      "SELECT brand, feed_type, bag_size FROM custom_feed_catalog ORDER BY id ASC"
    );
  } catch (_err) {
    return [];
  }
}

async function refreshCustomFeedCatalogCache() {
  const rows = await loadCustomFeedCatalogRows();
  customFeedCatalogCache.set(activeTenant(), rows);
  return rows;
}

function getCachedCustomFeedRows() {
  return customFeedCatalogCache.get(activeTenant()) || [];
}

function mergeFeedCatalog(baseCatalog, customRows) {
  const merged = {};
  for (const [brand, items] of Object.entries(baseCatalog || {})) {
    merged[brand] = (Array.isArray(items) ? items : []).map((i) => ({
      type: i.type,
      bagSize: Number(i.bagSize),
    }));
  }
  for (const row of customRows || []) {
    const brandName = String(row.brand || "").trim();
    const feedType = String(row.feed_type || "").trim();
    const bagSize = Number(row.bag_size);
    if (!brandName || !feedType || !Number.isFinite(bagSize) || bagSize <= 0) continue;
    let key = Object.keys(merged).find((b) => normalizeBrand(b) === normalizeBrand(brandName));
    if (!key) {
      key = brandName;
      merged[key] = [];
    }
    const exists = merged[key].some(
      (i) => normalizeFeedType(i.type) === normalizeFeedType(feedType) && Number(i.bagSize) === bagSize
    );
    if (!exists) merged[key].push({ type: feedType, bagSize });
  }
  return merged;
}

function catalogForActiveTenant() {
  return mergeFeedCatalog(baseCatalogForActiveTenant(), getCachedCustomFeedRows());
}

function normalizeBrand(name) {
  return String(name || "").toLowerCase().replace(/\s+feeds$/, "").trim();
}

function normalizeFeedType(name) {
  return String(name || "").toLowerCase().replace(/\s+bags?$/, "").trim();
}

function extractKgFromFeedType(name) {
  const m = String(name || "")
    .toLowerCase()
    .match(/(\d+(?:\.\d+)?)\s*kg\b/);
  return m ? Number(m[1]) : null;
}

function isLayersFeedType(name) {
  return /\blayers?\b/.test(String(name || "").toLowerCase());
}

function isDolaBrand(name) {
  return normalizeBrand(name) === normalizeBrand("Dola Feeds");
}

function canonicalFeedTypeForLookup(brand, feedType, bagSizeHint) {
  if (!isDolaBrand(brand) || !isLayersFeedType(feedType)) return feedType;
  const kg = extractKgFromFeedType(feedType) || Number(bagSizeHint) || null;
  if (kg === 10) return "Layers 10kg";
  if (kg === 20) return "Layers 20kg";
  return feedType;
}

/** Treat legacy labels like "Layers", "Layers bag", and "Layers 10kg" as equivalent when kg matches. */
function feedTypeEquivalent(a, b, aBagSizeHint, bBagSizeHint) {
  if (normalizeFeedType(a) === normalizeFeedType(b)) return true;
  if (!isLayersFeedType(a) || !isLayersFeedType(b)) return false;
  const kgA = extractKgFromFeedType(a) || Number(aBagSizeHint) || null;
  const kgB = extractKgFromFeedType(b) || Number(bBagSizeHint) || null;
  return kgA != null && kgB != null && kgA === kgB;
}

function resolveBrandKey(brand) {
  const target = normalizeBrand(brand);
  const catalogKeys = Object.keys(catalogForActiveTenant());
  return catalogKeys.find((b) => normalizeBrand(b) === target) || brand;
}

function feedCatalogTypeValue(brandKey, feedType) {
  const catalog = catalogForActiveTenant();
  const bk = resolveBrandKey(brandKey);
  const items = catalog[bk] || [];
  const target = normalizeFeedType(feedType);
  const found = items.find((i) => normalizeFeedType(i.type) === target);
  return found ? found.type : feedType;
}

/** Same catalog product as the client (canonical feed + bag size when provided). */
function inventoryRowMatchesCatalogProduct(rowBrand, rowFeedType, rowBagSize, catalogBrand, catalogFeedType, catalogBagSize) {
  const bk = resolveBrandKey(catalogBrand);
  if (resolveBrandKey(String(rowBrand || "")) !== bk) return false;
  if (catalogBagSize != null && String(catalogBagSize) !== "") {
    const bs = Number(catalogBagSize);
    if (Number.isFinite(bs) && bs > 0 && Number(rowBagSize) !== bs) return false;
  }
  const wantFt = feedCatalogTypeValue(bk, catalogFeedType);
  const rowFt = feedCatalogTypeValue(bk, rowFeedType);
  if (rowFt === wantFt) return true;
  if (normalizeFeedType(rowFeedType) === normalizeFeedType(catalogFeedType)) return true;
  return feedTypeEquivalent(rowFeedType, catalogFeedType, rowBagSize, catalogBagSize);
}

/** Shop calendar day for sales-date checks and reporting (Kenya default). Override with AMANA_TZ. */
const AMANA_TZ = process.env.AMANA_TZ || "Africa/Nairobi";

function todayDMY() {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: AMANA_TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date());
}

/** Parses DD/MM/YYYY; returns { y, m, d } or null. */
function parseSaleDateDMY(dateStr) {
  const s = String(dateStr || "").trim();
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y, m: mo, d };
}

function compareCalendarDates(a, b) {
  if (a.y !== b.y) return a.y - b.y;
  if (a.m !== b.m) return a.m - b.m;
  return a.d - b.d;
}

/** Canonical DD/MM/YYYY for inventory date storage and same-day merge lookup (avoids duplicate rows when padding differs). */
function normalizeInventoryDate(dateStr) {
  const p = parseSaleDateDMY(String(dateStr || "").trim());
  if (!p) return null;
  return `${String(p.d).padStart(2, "0")}/${String(p.m).padStart(2, "0")}/${p.y}`;
}

function inventoryProfitKey(brand, feedType, bagSize) {
  return `${normalizeBrand(brand)}|${normalizeFeedType(feedType)}|${Number(bagSize)}`;
}

/** Pass-through / agent bag sales (e.g. By Ufaray): stock reduces, total at cost, no margin in inventory profit. */
function normalizeThroughParty(val) {
  const s = String(val ?? "").trim();
  if (s === "") return null;
  const lower = s.toLowerCase();
  if (lower === "shop") return null;
  if (lower === "terry") return "Terry";
  if (lower === "cess") return "Cess";
  if (lower === "rose") return "Rose";
  if (lower === "ufaray") return "Ufaray";
  if (lower === "pigs page") return "Pigs Page";
  return s;
}

function normalizePassThroughStatus(val) {
  const s = String(val || "").trim().toLowerCase();
  return s === "cleared" || s === "solved" ? "cleared" : "pending";
}

function isThroughPartyBagSaleRow(row) {
  return normalizeThroughParty(row?.through_party) != null;
}

/** Bag size (kg) for a feed line from the catalog — used for kg sales and “bags sold from kg”. */
function catalogBagSizeForFeed(brandKey, feedType) {
  const items = catalogForActiveTenant()[resolveBrandKey(brandKey)];
  if (!items) return 50;
  const found = items.find((i) => normalizeFeedType(i.type) === normalizeFeedType(feedType));
  return Number(found?.bagSize) || 50;
}

/** Whole bags represented by a running total of kg sold (e.g. 50 kg â†’ 1 when bag size is 50). */
function bagsFromTotalKg(totalKg, bagSize) {
  const bs = Number(bagSize) || 50;
  if (bs <= 0) return 0;
  return Math.floor(Number(totalKg) / bs);
}

/** Map key: resolved brand + normalized feed type â†’ optional owner kg per opened bag (retail_feed_pricing.weight_kg). */
async function getRetailWeightKgByKeyMap() {
  const rfRows = await all("SELECT brand, feed_type, weight_kg FROM retail_feed_pricing");
  const m = new Map();
  for (const r of rfRows) {
    const bk = resolveBrandKey(r.brand);
    const key = `${bk}|${normalizeFeedType(r.feed_type)}`;
    const w = r.weight_kg == null || r.weight_kg === "" ? null : Number(r.weight_kg);
    if (Number.isFinite(w) && w > 0) m.set(key, w);
  }
  return m;
}

function effectiveKgPerOpenedBagForDisplay(weightMap, brandKey, feedType) {
  const key = `${resolveBrandKey(brandKey)}|${normalizeFeedType(feedType)}`;
  const w = weightMap.get(key);
  const catalog = catalogBagSizeForFeed(brandKey, feedType);
  if (w != null && w > 0) return w;
  return catalog;
}

function sortSalesKgRowsChronological(rows) {
  return [...rows].sort((a, b) => {
    const da = parseSaleDateDMY(String(a.date || "").trim());
    const db = parseSaleDateDMY(String(b.date || "").trim());
    if (da && db) {
      const c = compareCalendarDates(da, db);
      if (c !== 0) return c;
    } else if (da && !db) return -1;
    else if (!da && db) return 1;
    return Number(a.id) - Number(b.id);
  });
}

/** Kg sold from the currently open bag after a pool step (0 once a full bag is used up). */
function kgSoldInCurrentBagFromPool(pool, bagSize) {
  const p = roundMoney(Number(pool) || 0);
  const bs = Number(bagSize) || 0;
  if (!Number.isFinite(p) || p <= 1e-6 || !Number.isFinite(bs) || bs <= 0) return 0;
  const mod = roundMoney(p % bs);
  // Full bag(s) left with no partial remainder ⇒ nothing sold from the current open bag yet.
  if (mod <= 1e-6) return 0;
  return roundMoney(bs - mod);
}

/**
 * One Sales Per Kg line: apply bag_opened, auto-open when kg sold exceeds pool, subtract sold kg.
 */
function applySalesKgPoolStep(pool, bagSize, bagOpened, kgSold) {
  let p = roundMoney(Number(pool) || 0);
  let bagsAdded = 0;
  const bs = Number(bagSize) || 0;
  const explicitOpens = Math.max(0, Math.floor(Number(bagOpened || 0)));
  if (Number.isFinite(bs) && bs > 0) {
    p = roundMoney(p + explicitOpens * bs);
  }
  bagsAdded += explicitOpens;
  const sold = roundMoney(Number(kgSold || 0));
  let autoOpens = 0;
  // Epsilon: selling exactly the displayed remaining kg must not spuriously open another bag.
  if (Number.isFinite(bs) && bs > 0 && sold > p + 1e-6) {
    autoOpens = Math.ceil((sold - p) / bs);
    p = roundMoney(p + autoOpens * bs);
    bagsAdded += autoOpens;
  }
  p = roundMoney(p - sold);
  if (p < 0) p = 0;
  return {
    pool: p,
    bagsAdded,
    autoOpens,
    explicitOpens,
    kgInCurrentBag: kgSoldInCurrentBagFromPool(p, bs),
  };
}

/** Pool (kg remaining) immediately before a row in chronological order. */
function poolBeforeSalesKgRow(sortedRows, rowId, bagSize) {
  let pool = 0;
  for (const r of sortedRows) {
    if (Number(r.id) === Number(rowId)) return pool;
    pool = applySalesKgPoolStep(pool, bagSize, r.bag_opened, r.kg_sold).pool;
  }
  return pool;
}

/** bag_opened count needed on this row so kg_sold fits (includes auto-opens when kg exceeds pool). */
function requiredBagOpenedOnRow(poolBefore, bagSize, kgSold) {
  const sold = Number(kgSold || 0);
  if (sold <= poolBefore + 1e-6) return 0;
  return Math.ceil((sold - poolBefore) / bagSize);
}

/** Kg still available to sell from the current open bag given pool (kg remaining). */
function kgLeftInCurrentOpenBag(pool, bagSize) {
  const p = Number(pool) || 0;
  if (p <= 1e-6) return bagSize;
  const mod = p % bagSize;
  return mod === 0 ? bagSize : mod;
}

/**
 * Full bags completed on one line (accumulated kg in current bag reached bag size).
 * Matches applySalesKgPoolStep but counts only finished bags, not every bag opened.
 */
function countBagsCompletedInRow(poolBefore, bagSize, bagOpened, kgSold) {
  let p = Number(poolBefore) || 0;
  let completed = 0;
  const explicitOpens = Math.max(0, Math.floor(Number(bagOpened || 0)));
  p += explicitOpens * bagSize;
  let sold = Number(kgSold || 0);

  while (sold > 1e-6) {
    if (p <= 1e-6) {
      p = bagSize;
    }
    const left = kgLeftInCurrentOpenBag(p, bagSize);
    const take = Math.min(sold, left);
    sold -= take;
    p -= take;
    if (p < 0) p = 0;
    if (take >= left - 1e-6) {
      completed += 1;
      p = 0;
    }
  }
  return completed;
}

/**
 * Per-row Sales Per Kg display metrics from chronological pool walk (one staff member per product).
 */
function enrichSalesKgPoolMetrics(sortedRows, bagSize, options = {}) {
  const byId = new Map();
  if (!sortedRows.length) return byId;
  const allKgRows = options.allKgRows || sortedRows;
  const wm = options.weightMap || new Map();
  const first = sortedRows[0];
  const dateCanon = normalizeInventoryDate(first.date) || String(first.date || "").trim();
  let pool = remainingKgCarryoverBeforeSaleDateWithMap(
    dateCanon,
    first.brand,
    first.feed_type,
    allKgRows,
    wm,
    {
      // Each brand keeps its own open-bag pool. Sharing "Finisher" across brands
      // mixed leftovers (e.g. Isinya) into Spenza and broke Remaining / Accumulated.
      crossBrand: false,
      sameStaffOnly: true,
      createdBy: first.created_by,
    }
  );
  let bagsCompletedCumulative = 0;
  for (const r of sortedRows) {
    let bagOpenedForStep = Math.max(0, Math.floor(Number(r.bag_opened || 0)));
    if (pool > 1e-6 && bagOpenedForStep > 0) bagOpenedForStep = 0;
    const poolBefore = pool;
    const completedThisRow = countBagsCompletedInRow(
      poolBefore,
      bagSize,
      bagOpenedForStep,
      r.kg_sold
    );
    const step = applySalesKgPoolStep(pool, bagSize, bagOpenedForStep, r.kg_sold);
    pool = step.pool;
    bagsCompletedCumulative += completedThisRow;
    const hasOpenBag = pool > 1e-6 || step.kgInCurrentBag > 1e-6;
    const bagOpenedDisplay = hasOpenBag ? 1 : 0;
    byId.set(Number(r.id), {
      total_kgs_remaining: pool,
      accumulated_kg_sold: step.kgInCurrentBag,
      bags_sold_cumulative: bagsCompletedCumulative,
      bag_opened_display: bagOpenedDisplay,
      bags_sold_row_delta: completedThisRow,
    });
  }
  return byId;
}

/**
 * Bags taken from feed inventory for Sales Per Kg (explicit bag_opened + auto-opens).
 * Inventory is deducted when a bag is opened, not when the last kg from that bag is sold,
 * so staff can always record a sale of the remaining kg shown in Total(kgs) remaining.
 */
function totalBagsOpenedFromKgSalesChronological(productRows, weightMap) {
  if (!productRows.length) return 0;
  const sorted = sortSalesKgRowsChronological(productRows);
  const bk0 = resolveBrandKey(sorted[0].brand);
  const bagSize = effectiveKgPerOpenedBagForDisplay(weightMap, bk0, sorted[0].feed_type);
  if (!Number.isFinite(bagSize) || bagSize <= 0) return 0;
  let pool = 0;
  let bagsFromInventory = 0;
  for (const r of sorted) {
    let bagOpenedForStep = Math.max(0, Math.floor(Number(r.bag_opened || 0)));
    // Same rule as the Total(kgs) remaining column: do not count another open while kg remain.
    if (pool > 1e-6 && bagOpenedForStep > 0) bagOpenedForStep = 0;
    const step = applySalesKgPoolStep(pool, bagSize, bagOpenedForStep, r.kg_sold);
    pool = step.pool;
    bagsFromInventory += step.bagsAdded;
  }
  return bagsFromInventory;
}

/**
 * Full bags completed (50 kg or owner weight per bag) — matches Sales Per Kg “Bags sold”
 * display. Feed Inventory deductions use totalBagsOpenedFromKgSalesChronological instead.
 */
function totalBagsCompletedFromKgSalesChronological(productRows, weightMap) {
  if (!productRows.length) return 0;
  const sorted = sortSalesKgRowsChronological(productRows);
  const bk0 = resolveBrandKey(sorted[0].brand);
  const bagSize = effectiveKgPerOpenedBagForDisplay(weightMap, bk0, sorted[0].feed_type);
  if (!Number.isFinite(bagSize) || bagSize <= 0) return 0;
  let pool = 0;
  let bagsCompleted = 0;
  for (const r of sorted) {
    const poolBefore = pool;
    bagsCompleted += countBagsCompletedInRow(poolBefore, bagSize, r.bag_opened, r.kg_sold);
    pool = applySalesKgPoolStep(pool, bagSize, r.bag_opened, r.kg_sold).pool;
  }
  return bagsCompleted;
}

/** Previous per-calendar-day floor logic (used only to backfill missed stock deductions). */
function totalBagsDeductedLegacyDailyFloor(productRows, bagSize) {
  const byDay = new Map();
  for (const r of productRows) {
    const d = normalizeInventoryDate(r.date) || String(r.date || "").trim();
    byDay.set(d, (byDay.get(d) || 0) + Number(r.kg_sold || 0));
  }
  let total = 0;
  for (const kg of byDay.values()) {
    total += bagsFromTotalKg(kg, bagSize);
  }
  return total;
}

async function getSalesKgRowsForProduct(brandKey, rawFeedType) {
  const bk = resolveBrandKey(brandKey);
  const ftN = normalizeFeedType(rawFeedType);
  const rows = await all("SELECT * FROM sales_kg WHERE brand = ?", [bk]);
  return rows.filter((r) => normalizeFeedType(r.feed_type) === ftN);
}

async function countBagsOpenedForKgProduct(brandKey, rawFeedType) {
  const wm = await getRetailWeightKgByKeyMap();
  const rows = await getSalesKgRowsForProduct(brandKey, rawFeedType);
  return totalBagsOpenedFromKgSalesChronological(rows, wm);
}

/** @deprecated Prefer countBagsOpenedForKgProduct — inventory follows bags opened. */
async function countBagsCompletedForKgProduct(brandKey, rawFeedType) {
  return countBagsOpenedForKgProduct(brandKey, rawFeedType);
}

/** Sum of kg_sold for the same calendar line (date + brand + feed), optionally excluding one row. */
async function sumKgSoldForSalesKgLine(dateStr, brandKey, feedType, excludeId) {
  let sql =
    "SELECT COALESCE(SUM(kg_sold), 0) AS t FROM sales_kg WHERE date = ? AND brand = ? AND feed_type = ?";
  const params = [String(dateStr).trim(), brandKey, feedType];
  if (excludeId != null && Number.isFinite(Number(excludeId))) {
    sql += " AND id != ?";
    params.push(Number(excludeId));
  }
  const row = await get(sql, params);
  return Number(row?.t) || 0;
}

/** One accumulating kg line per employee per calendar day per product (brand + feed). */
async function getEmployeeConsolidatedSalesKgRow(dateStr, brandKey, feedType, createdBy) {
  return await get(
    `SELECT * FROM sales_kg WHERE date = ? AND brand = ? AND feed_type = ? AND created_by = ? ORDER BY id ASC LIMIT 1`,
    [String(dateStr).trim(), brandKey, feedType, createdBy]
  );
}

/** Kg still available from opened bags after prior sales (same feed; optional same staff, any brand). */
function remainingKgCarryoverBeforeSaleDateWithMap(
  dateCanonNorm,
  brandKey,
  rawFeedType,
  allKgRows,
  wm,
  options = {}
) {
  const targetP = parseSaleDateDMY(String(dateCanonNorm || "").trim());
  if (!targetP) return 0;
  const ftN = normalizeFeedType(rawFeedType);
  const bagSize = effectiveKgPerOpenedBagForDisplay(wm, brandKey, rawFeedType);
  if (!Number.isFinite(bagSize) || bagSize <= 0) return 0;
  const sameStaffOnly = Boolean(options.sameStaffOnly);
  const staffCreator = options.createdBy != null ? String(options.createdBy).trim() : "";
  const filtered = [];
  for (const r of allKgRows) {
    if (!options.crossBrand && resolveBrandKey(r.brand) !== resolveBrandKey(brandKey)) continue;
    if (normalizeFeedType(r.feed_type) !== ftN) continue;
    if (sameStaffOnly && staffCreator && String(r.created_by ?? "").trim() !== staffCreator) continue;
    const rd = parseSaleDateDMY(String(r.date || "").trim());
    if (!rd) continue;
    if (compareCalendarDates(rd, targetP) >= 0) continue;
    filtered.push(r);
  }
  filtered.sort((a, b) => {
    const da = parseSaleDateDMY(String(a.date || "").trim());
    const db = parseSaleDateDMY(String(b.date || "").trim());
    if (da && db) {
      const c = compareCalendarDates(da, db);
      if (c !== 0) return c;
    } else if (da && !db) return -1;
    else if (!da && db) return 1;
    return Number(a.id) - Number(b.id);
  });
  let pool = 0;
  for (const r of filtered) {
    let bagOpenedForStep = Math.max(0, Math.floor(Number(r.bag_opened || 0)));
    if (pool > 1e-6 && bagOpenedForStep > 0) bagOpenedForStep = 0;
    pool = applySalesKgPoolStep(pool, bagSize, bagOpenedForStep, r.kg_sold).pool;
  }
  return pool;
}

/** Sum bag_opened for this product on the same calendar day (all users), optional exclude row id. */
async function sumBagOpenedTodayForProduct(brandKey, rawFeedType, dateCanonNorm, excludeId) {
  const rows = await all("SELECT id, date, feed_type, bag_opened FROM sales_kg WHERE brand = ?", [brandKey]);
  const ftN = normalizeFeedType(rawFeedType);
  let sum = 0;
  for (const r of rows) {
    if (normalizeInventoryDate(r.date) !== dateCanonNorm) continue;
    if (normalizeFeedType(r.feed_type) !== ftN) continue;
    if (excludeId != null && Number(r.id) === Number(excludeId)) continue;
    sum += Number(r.bag_opened || 0);
  }
  return sum;
}

/**
 * Kg remaining right now for a staff member + product — same meaning as Total(kgs) remaining.
 * Carryover covers days before `dateCanon`; then only that calendar day's rows are applied
 * (avoids double-counting prior days, which wrongly forced a new bag open).
 */
function currentSalesKgRemainingForStaff(dateCanon, brandKey, feedType, createdBy, allKgRows, weightMap) {
  const bagSize = effectiveKgPerOpenedBagForDisplay(weightMap, brandKey, feedType);
  if (!Number.isFinite(bagSize) || bagSize <= 0) return 0;
  const staff = String(createdBy ?? "").trim();
  let pool = remainingKgCarryoverBeforeSaleDateWithMap(
    dateCanon,
    brandKey,
    feedType,
    allKgRows,
    weightMap,
    { crossBrand: false, sameStaffOnly: true, createdBy: staff }
  );
  const ftN = normalizeFeedType(feedType);
  const bk = resolveBrandKey(brandKey);
  const todayRows = [];
  for (const r of allKgRows) {
    if (resolveBrandKey(r.brand) !== bk) continue;
    if (normalizeFeedType(r.feed_type) !== ftN) continue;
    if (staff && String(r.created_by ?? "").trim() !== staff) continue;
    if (normalizeInventoryDate(r.date) !== dateCanon) continue;
    todayRows.push(r);
  }
  for (const r of sortSalesKgRowsChronological(todayRows)) {
    let bagOpenedForStep = Math.max(0, Math.floor(Number(r.bag_opened || 0)));
    if (pool > 1e-6 && bagOpenedForStep > 0) bagOpenedForStep = 0;
    pool = applySalesKgPoolStep(pool, bagSize, bagOpenedForStep, r.kg_sold).pool;
  }
  return pool;
}

function enrichSalesKgRowsWithCumulative(rows, weightMap) {
  const wm = weightMap || new Map();
  const byProduct = new Map();
  for (const r of rows) {
    const bk = resolveBrandKey(r.brand);
    const key = `${bk}|${normalizeFeedType(r.feed_type)}`;
    if (!byProduct.has(key)) byProduct.set(key, []);
    byProduct.get(key).push(r);
  }

  const idToExtra = new Map();

  for (const [, productRows] of byProduct) {
    const bk0 = resolveBrandKey(productRows[0].brand);
    const bagSize = effectiveKgPerOpenedBagForDisplay(wm, bk0, productRows[0].feed_type);
    const byCreator = new Map();
    for (const r of productRows) {
      const ck = String(r.created_by ?? "").trim();
      if (!byCreator.has(ck)) byCreator.set(ck, []);
      byCreator.get(ck).push(r);
    }
    for (const [, creatorRows] of byCreator) {
      const sortedChrono = sortSalesKgRowsChronological(creatorRows);
      const metrics = enrichSalesKgPoolMetrics(sortedChrono, bagSize, {
        allKgRows: rows,
        weightMap: wm,
      });
      for (const [id, meta] of metrics) {
        idToExtra.set(id, meta);
      }
    }
  }

  return rows.map((r) => {
    const extra = idToExtra.get(Number(r.id)) || {
      bags_sold_cumulative: 0,
      bag_opened_display: 0,
      total_kgs_remaining: 0,
      accumulated_kg_sold: 0,
    };
    return { ...r, ...extra };
  });
}

/** Adds delta (can be negative) to retail_feed_pricing.accumulated_profit for this product line. */
async function adjustRetailAccumulatedProfitDelta(brandKey, feedType, profitDelta) {
  const rf = await getRetailFeedLine(brandKey, feedType);
  if (!rf) return;
  const now = new Date().toISOString();
  await run(
    `UPDATE retail_feed_pricing SET accumulated_profit = accumulated_profit + ?, updated_at = ? WHERE id = ?`,
    [Number(profitDelta) || 0, now, rf.id]
  );
}

const EMPLOYEE_SALE_EDIT_WINDOW_MS = 60 * 60 * 1000;
/** Sales Per Bags only: staff may edit or delete their own rows within this window after `created_at`. */
const EMPLOYEE_BAG_SALE_EDIT_WINDOW_MS = 4 * 60 * 60 * 1000;
/** Sales Per Kg: staff may DELETE their own rows within this window after `created_at` (PUT still uses 1h). */
const EMPLOYEE_KG_SALE_DELETE_WINDOW_MS = 4 * 60 * 60 * 1000;

/**
 * Employees may only change a sale within the allowed window after first record (`created_at`).
 * Bag PUT: `EMPLOYEE_BAG_SALE_EDIT_WINDOW_MS` (4h). Kg PUT: default 1h. Kg DELETE: `EMPLOYEE_KG_SALE_DELETE_WINDOW_MS` (4h). Chicken exempt.
 */
function assertEmployeeSaleEditAllowed(req, res, saleRow, editWindowMs) {
  if (req.user.role !== "employee") return true;
  const windowMs =
    Number.isFinite(editWindowMs) && editWindowMs > 0 ? editWindowMs : EMPLOYEE_SALE_EDIT_WINDOW_MS;
  const hours = windowMs / (60 * 60 * 1000);
  const hoursLabel = Number.isInteger(hours) ? `${hours} hour${hours === 1 ? "" : "s"}` : `${hours.toFixed(1)} hours`;
  const createdIso = saleRow.created_at || saleRow.updated_at;
  if (!createdIso) {
    res.status(403).json({
      error: `Employees can only change a sale within ${hoursLabel} of when it was recorded (record time is missing). Ask the owner.`,
    });
    return false;
  }
  const createdMs = new Date(createdIso).getTime();
  if (!Number.isFinite(createdMs)) {
    res.status(403).json({
      error: `Employees can only change a sale within ${hoursLabel} of when it was recorded. Ask the owner.`,
    });
    return false;
  }
  if (Date.now() - createdMs > windowMs) {
    res.status(403).json({
      error: `This sale can no longer be edited or deleted (${hoursLabel} after it was recorded). Ask the owner if a change is needed.`,
    });
    return false;
  }
  return true;
}

/** Inventory rows (owner) vs staff sales (employee) are separate; only the matching role may edit. */
async function assertChickenSaleRowMatchesActor(req, res, saleRow) {
  const u = await get("SELECT role FROM users WHERE username = ?", [saleRow.created_by]);
  const creatorRole = u?.role;
  if (creatorRole !== "owner" && creatorRole !== "employee") {
    res.status(403).json({ error: "Cannot access this record." });
    return false;
  }
  if (req.user.role === "owner" && creatorRole !== "owner") {
    res.status(403).json({ error: "You can only edit your own chicks-in-shop inventory records." });
    return false;
  }
  if (req.user.role === "employee" && creatorRole !== "employee") {
    res.status(403).json({ error: "You can only edit staff chick sales." });
    return false;
  }
  return true;
}

/** Employees may set the sale date, but not to a calendar day before the current shop day (real time). */
function employeeSaleDateAllowed(req, res, dateStr) {
  if (req.user.role !== "employee") return true;
  const sale = parseSaleDateDMY(dateStr);
  if (!sale) {
    res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
    return false;
  }
  const today = parseSaleDateDMY(todayDMY());
  if (!today) return true;
  if (compareCalendarDates(sale, today) < 0) {
    res.status(400).json({
      error: "Sales cannot be recorded for a day that has already passed. Use today's date or a later day.",
    });
    return false;
  }
  return true;
}

/**
 * Per inventory line (brand + feed + bag size): cumulative profit from shop Sales Per Bags only
 * (SUM(bags_sold) Ã— current margin) for the current calendar month. Rows with through_party set are excluded.
 */
async function cumulativeBagSalesProfitByInventoryLines(monthKey = null) {
  const mk = monthKey || monthKeyFromDMY(todayDMY());
  const invRows = await all("SELECT brand, feed_type, bag_size, profit_margin_per_bag FROM inventory");
  const marginMap = new Map();
  for (const inv of invRows) {
    marginMap.set(inventoryProfitKey(inv.brand, inv.feed_type, inv.bag_size), Number(inv.profit_margin_per_bag) || 0);
  }
  const sbRows = await all(
    `SELECT brand, feed_type, bag_size, bags_sold, date FROM sales_bags
     WHERE through_party IS NULL OR TRIM(COALESCE(through_party, '')) = ''`
  );
  const bagTotalsByKey = new Map();
  for (const row of sbRows) {
    if (mk) {
      const rowMonth = monthKeyFromDMY(normalizeInventoryDate(row.date) || row.date);
      if (rowMonth !== mk) continue;
    }
    const key = inventoryProfitKey(row.brand, row.feed_type, row.bag_size);
    const add = Number(row.bags_sold) || 0;
    bagTotalsByKey.set(key, (bagTotalsByKey.get(key) || 0) + add);
  }
  const profits = new Map();
  for (const [key, totalBags] of bagTotalsByKey) {
    const m = marginMap.get(key);
    if (m != null) {
      profits.set(key, (Number(totalBags) || 0) * m);
    }
  }
  return profits;
}

/** All-time bags sold as pass-through / agent sales (e.g. By Ufaray) per inventory line key. */
async function passThroughBagTotalsByInventoryLines() {
  const sbRows = await all("SELECT brand, feed_type, bag_size, bags_sold, through_party FROM sales_bags");
  const totals = new Map();
  for (const row of sbRows) {
    if (!isThroughPartyBagSaleRow(row)) continue;
    const key = inventoryProfitKey(row.brand, row.feed_type, row.bag_size);
    const add = Number(row.bags_sold) || 0;
    totals.set(key, (totals.get(key) || 0) + add);
  }
  return totals;
}

/** Sum of cumulative bag-sales profit across all inventory lines (current calendar month by default). */
async function computeCumulativeFeedBagSalesProfit(monthKey = null) {
  const lineMap = await cumulativeBagSalesProfitByInventoryLines(monthKey);
  let total = 0;
  for (const v of lineMap.values()) total += v;
  const today = todayDMY();
  return { totalProfit: total, today, timeZone: AMANA_TZ };
}

/** Cumulative retail kg profit (sum of per-line accumulated_profit; grows with each staff sale, not reset by day). */
async function computeCumulativeRetailKgProfit() {
  const row = await get(`SELECT COALESCE(SUM(accumulated_profit), 0) AS total FROM retail_feed_pricing`);
  const totalProfit = Number(row?.total) || 0;
  const today = todayDMY();
  return { totalProfit, today, timeZone: AMANA_TZ };
}

/** All inventory rows for this product (same brand, feed, bag size), oldest first â€” used to aggregate stock and sell FIFO. */
async function getInventoryRowsForProduct(brand, feedType, bagSize) {
  const rows = await all(
    `SELECT * FROM inventory
     WHERE bag_size = ?
     ORDER BY id ASC`,
    [Number(bagSize)]
  );
  return rows.filter((r) =>
    inventoryRowMatchesCatalogProduct(r.brand, r.feed_type, r.bag_size, brand, feedType, bagSize)
  );
}

/** Newest row for this product (pricing / primary metadata). */
async function getInventoryItem(brand, feedType, bagSize) {
  const rows = await getInventoryRowsForProduct(brand, feedType, bagSize);
  return rows.length ? rows[rows.length - 1] : null;
}

/** Newest inventory row for same brand + feed type, regardless of bag size (fallback for legacy/mismatched saved bag sizes). */
async function getInventoryItemAnyBagSize(brand, feedType, bagSizeHint) {
  const rows = await all("SELECT * FROM inventory ORDER BY id ASC");
  const matched = rows.filter(
    (r) =>
      resolveBrandKey(r.brand) === resolveBrandKey(brand) &&
      feedTypeEquivalent(r.feed_type, feedType, r.bag_size, bagSizeHint)
  );
  return matched.length ? matched[matched.length - 1] : null;
}

/** Newest inventory row for same brand and bag size, regardless of feed type (fallback for legacy feed labels). */
async function getInventoryItemByBrandAndBagSize(brand, bagSize) {
  const rows = await all("SELECT * FROM inventory ORDER BY id ASC");
  const targetBag = Number(bagSize);
  const matched = rows.filter(
    (r) => resolveBrandKey(r.brand) === resolveBrandKey(brand) && Number(r.bag_size) === targetBag
  );
  return matched.length ? matched[matched.length - 1] : null;
}

/** Newest inventory row for this brand, regardless of feed type and bag size (last-resort fallback). */
async function getInventoryItemByBrandAny(brand) {
  const rows = await all("SELECT * FROM inventory ORDER BY id ASC");
  const matched = rows.filter((r) => resolveBrandKey(r.brand) === resolveBrandKey(brand));
  return matched.length ? matched[matched.length - 1] : null;
}

/** Inventory lines saved on this same calendar date with matching brand, feed type, and bag size (for owner merge on new save). Dates are compared in canonical form. */
async function findInventoryRowsSameDayProduct(dateStr, brand, feedType, bagSize) {
  const targetDay = normalizeInventoryDate(dateStr);
  if (!targetDay) return [];
  const bs = Number(bagSize);
  const rows = await all(
    `SELECT * FROM inventory WHERE bag_size = ? ORDER BY id ASC`,
    [bs]
  );
  return rows.filter(
    (r) =>
      normalizeInventoryDate(r.date) === targetDay &&
      normalizeBrand(r.brand) === normalizeBrand(brand) &&
      normalizeFeedType(r.feed_type) === normalizeFeedType(feedType)
  );
}

const PRICE_MATCH_EPS = 0.015;

/** Store money as 2 dp to avoid SQLite REAL drift (e.g. 4299.999999 in the DB). */
function roundMoney(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return NaN;
  return Math.round(x * 100) / 100;
}

function salePriceMatchesInventory(expected, submitted) {
  const e = Number(expected);
  const s = Number(submitted);
  if (!Number.isFinite(e) || !Number.isFinite(s)) return false;
  return Math.abs(e - s) <= PRICE_MATCH_EPS;
}

/** Owner-defined retail kg price/margin for a catalog line (one row per brand + feed). */
async function getRetailFeedLine(brandKey, feedType) {
  const canonFeed =
    (catalogForActiveTenant()[resolveBrandKey(brandKey)] || []).find(
      (i) => normalizeFeedType(i.type) === normalizeFeedType(feedType)
    )?.type || feedType;
  return await get("SELECT * FROM retail_feed_pricing WHERE brand = ? AND feed_type = ?", [
    resolveBrandKey(brandKey),
    canonFeed,
  ]);
}

async function adjustRetailAccumulatedProfit(brandKey, feedType, deltaProfit) {
  const rf = await getRetailFeedLine(brandKey, feedType);
  if (!rf) return;
  const now = new Date().toISOString();
  await run(
    `UPDATE retail_feed_pricing SET accumulated_profit = COALESCE(accumulated_profit, 0) + ?, updated_at = ? WHERE id = ?`,
    [Number(deltaProfit) || 0, now, rf.id]
  );
}

/** Employees must use the ownerâ€™s selling price from inventory (bags: per bag; kg: retail price if set, else per kg from Feed Inventory). */
async function assertEmployeeFeedSalePrices(req, res, mode, p) {
  if (req.user.role !== "employee") return true;
  if (normalizeThroughParty(p.through_party) != null) return true;
  const brandKey = resolveBrandKey(p.brand);
  const items = catalogForActiveTenant()[brandKey];
  const defaultBagSize =
    items?.find((i) => normalizeFeedType(i.type) === normalizeFeedType(p.feed_type))?.bagSize || 50;
  const lookupFeedType = canonicalFeedTypeForLookup(brandKey, p.feed_type, defaultBagSize);
  const item =
    mode === "bags"
      ? await getInventoryItem(brandKey, lookupFeedType, Number(p.bag_size))
      : await getInventoryItem(brandKey, lookupFeedType, defaultBagSize);
  let itemResolved = item || (await getInventoryItemAnyBagSize(brandKey, lookupFeedType, defaultBagSize));
  if (!itemResolved && mode === "kg") {
    itemResolved =
      (await getInventoryItemByBrandAndBagSize(brandKey, defaultBagSize)) ||
      (await getInventoryItemByBrandAny(brandKey));
  }
  if (!itemResolved) {
    res.status(400).json({
      error: "No inventory record for this product. The owner must add it under Feed Inventory first.",
    });
    return false;
  }
  const selling = Number(itemResolved.selling_price);
  const bagKg = Number(itemResolved.bag_size) || Number(defaultBagSize);
  if (mode === "bags") {
    if (!salePriceMatchesInventory(selling, p.price_per_bag)) {
      res.status(400).json({
        error: "Price per bag must match the selling price set by the owner in Feed Inventory for this product.",
      });
      return false;
    }
    return true;
  }
  if (mode === "kg") {
    if (bagKg <= 0) {
      res.status(400).json({ error: "Invalid bag size for this product in inventory." });
      return false;
    }
    const rf = await getRetailFeedLine(brandKey, lookupFeedType);
    if (rf) {
      if (!salePriceMatchesInventory(Number(rf.price_per_kg), p.price_per_kg)) {
        res.status(400).json({
          error:
            "Price per kg must match the ownerâ€™s retail price set under Retail Feed Inventory for this product.",
        });
        return false;
      }
      return true;
    }
    const expectedPerKg = selling / bagKg;
    if (!salePriceMatchesInventory(expectedPerKg, p.price_per_kg)) {
      res.status(400).json({
        error:
          "Price per kg must match the ownerâ€™s selling price divided by bag size (kg) for this product in Feed Inventory.",
      });
      return false;
    }
    return true;
  }
  return true;
}

async function adjustChickenBreedAccumulatedProfit(breed, deltaProfit) {
  if (!breed) return;
  await run(
    `UPDATE chicken_breeds SET accumulated_profit = COALESCE(accumulated_profit, 0) + ?, updated_at = ? WHERE breed = ?`,
    [Number(deltaProfit) || 0, new Date().toISOString(), breed]
  );
}

/** Staff chick sales: margin counts toward breed totals/UI only when payment is Delivered. */
function chickenStaffSalePaymentIsCleared(row) {
  const s = String(row?.payment_status ?? "pending").trim().toLowerCase();
  return s === "delivered" || s === "cleared";
}

/**
 * Staff chick sales: bundled feed line from Feed Inventory (brand + feed type + bag qty).
 * Recomputes `feed_line_total` from current inventory selling price Ã— bags (never trust client total).
 * @returns {Promise<{feed_brand: string|null, feed_type: string|null, feed_bag_qty: number|null, feed_line_total: number|null}|null>} null if validation failed (response already sent).
 */
async function resolveEmployeeChickenFeedBundle(req, res, p, existingRow = null) {
  if (req.user.role !== "employee") {
    return { feed_brand: null, feed_type: null, feed_bag_qty: null, feed_line_total: null };
  }
  const brandRaw =
    p.feed_brand != null && String(p.feed_brand).trim() !== ""
      ? String(p.feed_brand).trim()
      : existingRow?.feed_brand != null && String(existingRow.feed_brand).trim() !== ""
        ? String(existingRow.feed_brand).trim()
        : "";
  const feedTypeRaw =
    p.feed_type != null && String(p.feed_type).trim() !== ""
      ? String(p.feed_type).trim()
      : existingRow?.feed_type != null && String(existingRow.feed_type).trim() !== ""
        ? String(existingRow.feed_type).trim()
        : "";
  if (!brandRaw || !feedTypeRaw) {
    return { feed_brand: null, feed_type: null, feed_bag_qty: null, feed_line_total: null };
  }
  let bagQtyRaw = p.feed_bag_qty;
  if (bagQtyRaw === undefined || bagQtyRaw === null || String(bagQtyRaw).trim() === "") {
    if (existingRow != null && existingRow.feed_bag_qty != null && String(existingRow.feed_bag_qty).trim() !== "") {
      bagQtyRaw = existingRow.feed_bag_qty;
    } else {
      bagQtyRaw = 0;
    }
  }
  const bagQty = bagQtyRaw === "" || bagQtyRaw == null ? NaN : Math.floor(Number(bagQtyRaw));
  if (!Number.isFinite(bagQty) || bagQty < 0) {
    res.status(400).json({ error: "Feed quantity (bags) must be a whole number zero or greater." });
    return null;
  }
  const brandKey = resolveBrandKey(brandRaw);
  const catalog = catalogForActiveTenant();
  if (!catalog[brandKey] || !Array.isArray(catalog[brandKey]) || !catalog[brandKey].length) {
    res.status(400).json({ error: "Unknown feed brand for this site." });
    return null;
  }
  const ftCanon = feedCatalogTypeValue(brandKey, feedTypeRaw);
  const typeOk = catalog[brandKey].some((i) => normalizeFeedType(i.type) === normalizeFeedType(ftCanon));
  if (!typeOk) {
    res.status(400).json({ error: "Select a valid feed type for this brand." });
    return null;
  }
  const defaultBagSize = catalogBagSizeForFeed(brandKey, ftCanon);
  const lookupFeedType = canonicalFeedTypeForLookup(brandKey, ftCanon, defaultBagSize);
  let itemResolved =
    (await getInventoryItem(brandKey, lookupFeedType, Number(defaultBagSize))) ||
    (await getInventoryItemAnyBagSize(brandKey, lookupFeedType, defaultBagSize));
  if (!itemResolved) {
    res.status(400).json({
      error: "No Feed Inventory line for this brand and feed type. The owner must add stock first.",
    });
    return null;
  }
  const selling = Number(itemResolved.selling_price);
  if (!Number.isFinite(selling) || selling < 0) {
    res.status(400).json({ error: "Feed Inventory selling price is missing for this product." });
    return null;
  }
  const storedBrand = resolveBrandKey(itemResolved.brand) || brandKey;
  const storedType = feedCatalogTypeValue(brandKey, itemResolved.feed_type) || ftCanon;
  const lineTotal = bagQty * selling;
  return {
    feed_brand: storedBrand,
    feed_type: storedType,
    feed_bag_qty: bagQty,
    feed_line_total: lineTotal,
  };
}

/**
 * Optional second feed line for employee chicken sales (same logic as resolveEmployeeChickenFeedBundle
 * but uses feed_brand2/feed_type2/feed_bag_qty2 fields). Returns null fields when not provided.
 */
async function resolveEmployeeChickenFeedBundle2(req, res, p, existingRow = null) {
  if (req.user.role !== "employee") {
    return { feed_brand2: null, feed_type2: null, feed_bag_qty2: null, feed_line_total2: null };
  }
  const brandRaw =
    p.feed_brand2 != null && String(p.feed_brand2).trim() !== ""
      ? String(p.feed_brand2).trim()
      : existingRow?.feed_brand2 != null && String(existingRow.feed_brand2).trim() !== ""
        ? String(existingRow.feed_brand2).trim()
        : "";
  const feedTypeRaw =
    p.feed_type2 != null && String(p.feed_type2).trim() !== ""
      ? String(p.feed_type2).trim()
      : existingRow?.feed_type2 != null && String(existingRow.feed_type2).trim() !== ""
        ? String(existingRow.feed_type2).trim()
        : "";
  if (!brandRaw || !feedTypeRaw) {
    return { feed_brand2: null, feed_type2: null, feed_bag_qty2: null, feed_line_total2: null };
  }
  let bagQtyRaw = p.feed_bag_qty2;
  if (bagQtyRaw === undefined || bagQtyRaw === null || String(bagQtyRaw).trim() === "") {
    if (existingRow != null && existingRow.feed_bag_qty2 != null && String(existingRow.feed_bag_qty2).trim() !== "") {
      bagQtyRaw = existingRow.feed_bag_qty2;
    } else {
      bagQtyRaw = 0;
    }
  }
  const bagQty = bagQtyRaw === "" || bagQtyRaw == null ? NaN : Math.floor(Number(bagQtyRaw));
  if (!Number.isFinite(bagQty) || bagQty < 0) {
    res.status(400).json({ error: "Feed 2 quantity (bags) must be a whole number zero or greater." });
    return null;
  }
  const brandKey = resolveBrandKey(brandRaw);
  const catalog = catalogForActiveTenant();
  if (!catalog[brandKey] || !Array.isArray(catalog[brandKey]) || !catalog[brandKey].length) {
    res.status(400).json({ error: "Unknown feed brand (2nd feed) for this site." });
    return null;
  }
  const ftCanon = feedCatalogTypeValue(brandKey, feedTypeRaw);
  const typeOk = catalog[brandKey].some((i) => normalizeFeedType(i.type) === normalizeFeedType(ftCanon));
  if (!typeOk) {
    res.status(400).json({ error: "Select a valid feed type for the 2nd feed brand." });
    return null;
  }
  const defaultBagSize = catalogBagSizeForFeed(brandKey, ftCanon);
  const lookupFeedType = canonicalFeedTypeForLookup(brandKey, ftCanon, defaultBagSize);
  let itemResolved =
    (await getInventoryItem(brandKey, lookupFeedType, Number(defaultBagSize))) ||
    (await getInventoryItemAnyBagSize(brandKey, lookupFeedType, defaultBagSize));
  if (!itemResolved) {
    res.status(400).json({
      error: "No Feed Inventory line for the 2nd feed brand and type. The owner must add stock first.",
    });
    return null;
  }
  const selling = Number(itemResolved.selling_price);
  if (!Number.isFinite(selling) || selling < 0) {
    res.status(400).json({ error: "Feed Inventory selling price is missing for the 2nd feed product." });
    return null;
  }
  const storedBrand = resolveBrandKey(itemResolved.brand) || brandKey;
  const storedType = feedCatalogTypeValue(brandKey, itemResolved.feed_type) || ftCanon;
  const lineTotal = bagQty * selling;
  return {
    feed_brand2: storedBrand,
    feed_type2: storedType,
    feed_bag_qty2: bagQty,
    feed_line_total2: lineTotal,
  };
}

async function assertEmployeeChickenSalePrice(req, res, breed, unitPrice) {
  if (req.user.role !== "employee") return true;
  const row = await get("SELECT selling_price FROM chicken_breeds WHERE breed = ?", [breed]);
  if (!row) {
    res.status(400).json({ error: "Unknown breed." });
    return false;
  }
  if (!salePriceMatchesInventory(Number(row.selling_price), unitPrice)) {
    res.status(400).json({
      error: "Price per chick must match the selling price set by the owner in Chicken Sales Inventory.",
    });
    return false;
  }
  return true;
}

/** Staff chick sales: optional customer ledger fields. Owner inventory lines store empty / zero. */
function normalizeChickenCustomerPayment(p, totalAmount, role) {
  if (role !== "employee") {
    return { customer_name: "", customer_phone: "", money_paid: 0, payment_status: "pending", delivery_status: "pending" };
  }
  const customer_name = String(p.customer_name || "").trim();
  const customer_phone = String(p.customer_phone || "").trim();
  let money_paid = p.money_paid === "" || p.money_paid == null ? 0 : Number(p.money_paid);
  if (!Number.isFinite(money_paid) || money_paid < 0) money_paid = 0;
  let payment_status = String(p.payment_status || "pending").toLowerCase();
  if (payment_status === "cleared") payment_status = "delivered";
  if (payment_status !== "delivered" && payment_status !== "pending") payment_status = "pending";
  let delivery_status = String(p.delivery_status || "pending").toLowerCase();
  if (delivery_status !== "delivered" && delivery_status !== "pending") delivery_status = "pending";
  if (payment_status === "delivered" && money_paid < totalAmount - 1e-9) {
    money_paid = totalAmount;
  }
  return { customer_name, customer_phone, money_paid, payment_status, delivery_status };
}

/**
 * Owner sends buying_price, selling_price, profit_margin_per chick; margin_snap uses profit_margin_per_chick
 * (must match selling âˆ’ buying within tolerance). Otherwise margin comes from chicken_breeds.
 */
async function resolveChickenSaleMarginSnap(req, res, breed, unitPrice, body) {
  const p = body || {};
  const hasOwnerPrices =
    req.user.role === "owner" &&
    p.buying_price != null &&
    p.selling_price != null &&
    String(p.buying_price).trim() !== "" &&
    String(p.selling_price).trim() !== "";
  if (hasOwnerPrices) {
    const buy = Number(p.buying_price);
    const sell = Number(p.selling_price);
    if (!Number.isFinite(buy) || !Number.isFinite(sell) || buy < 0 || sell < 0) {
      res.status(400).json({ error: "Buying and selling prices must be valid non-negative numbers." });
      return null;
    }
    if (!salePriceMatchesInventory(sell, unitPrice)) {
      res.status(400).json({ error: "Recorded price per chick must match the selling price." });
      return null;
    }
    const pmRaw =
      p.profit_margin_per_chick != null && String(p.profit_margin_per_chick).trim() !== ""
        ? Number(p.profit_margin_per_chick)
        : NaN;
    if (!Number.isFinite(pmRaw) || pmRaw < 0) {
      res.status(400).json({ error: "Profit margin per chick is required and must be a non-negative number." });
      return null;
    }
    const implied = sell - buy;
    if (Math.abs(pmRaw - implied) > PRICE_MATCH_EPS) {
      res.status(400).json({ error: "Profit margin must equal selling price minus buying price." });
      return null;
    }
    return pmRaw;
  }
  const breedRow = await get("SELECT profit_margin_per_chick FROM chicken_breeds WHERE breed = ?", [breed]);
  if (!breedRow) {
    res.status(400).json({ error: "Breed not found." });
    return null;
  }
  return Number(breedRow.profit_margin_per_chick) || 0;
}

/** When the owner saves a sale with buying/selling prices, keep `chicken_breeds` in sync so staff defaults stay current. */
async function syncChickenBreedPricesFromOwnerSale(req, breed, p, marginSnap) {
  if (req.user.role !== "owner") return;
  if (
    p.buying_price == null ||
    p.selling_price == null ||
    String(p.buying_price).trim() === "" ||
    String(p.selling_price).trim() === ""
  ) {
    return;
  }
  const b = Number(p.buying_price);
  const s = Number(p.selling_price);
  if (!Number.isFinite(b) || !Number.isFinite(s) || b < 0 || s < 0) return;
  const m = Number(marginSnap);
  const nowIso = new Date().toISOString();
  await run(
    `UPDATE chicken_breeds SET buying_price = ?, selling_price = ?, profit_margin_per_chick = ?, updated_at = ? WHERE breed = ?`,
    [b, s, Number.isFinite(m) ? m : 0, nowIso, breed]
  );
}

async function reverseChickenSaleProfitEffect(row) {
  if (!row || !row.breed) return;
  const u = await get("SELECT role FROM users WHERE username = ?", [row.created_by]);
  if (u?.role !== "employee") return;
  if (!chickenStaffSalePaymentIsCleared(row)) return;
  if (row.margin_snap == null) return;
  const m = Number(row.margin_snap);
  if (!Number.isFinite(m) || m === 0) return;
  const q = Number(row.quantity_birds) || 0;
  await adjustChickenBreedAccumulatedProfit(row.breed, -q * m);
}

/**
 * Staff chicken sales may include bundled feed bags. These should reduce Feed Inventory stock
 * when sale rows are created/updated, and be restored when rows are reversed/deleted.
 */
async function applyChickenSaleFeedInventoryEffect(row, { reverse = false, skipRoleCheck = false } = {}) {
  if (!row) return;
  if (!skipRoleCheck) {
    const u = await get("SELECT role FROM users WHERE username = ?", [row.created_by]);
    if (u?.role !== "employee") return;
  }
  async function applyOneFeedLine(brandField, typeField, qtyField) {
    const brandRaw = String(row[brandField] || "").trim();
    const feedTypeRaw = String(row[typeField] || "").trim();
    const bags = Math.floor(Number(row[qtyField]));
    if (!brandRaw || !feedTypeRaw) return;
    if (!Number.isFinite(bags) || bags <= 0) return;
    const brandKey = resolveBrandKey(brandRaw);
    const feedTypeCanon = feedCatalogTypeValue(brandKey, feedTypeRaw);
    const bagSize = catalogBagSizeForFeed(brandKey, feedTypeCanon);
    if (!Number.isFinite(bagSize) || bagSize <= 0) return;
    await adjustInventoryBags({
      brand: brandKey,
      feedType: feedTypeCanon,
      bagSize,
      deltaBags: reverse ? bags : -bags,
      recordProfit: false,
    });
  }
  await applyOneFeedLine("feed_brand", "feed_type", "feed_bag_qty");
  await applyOneFeedLine("feed_brand2", "feed_type2", "feed_bag_qty2");
}

function isChickenFeedInventoryStockError(err) {
  const msg = String(err?.message || "");
  return /No matching feed inventory item found|Not enough bags in stock/i.test(msg);
}

/**
 * Staff margin totals: only rows with Payment status = Delivered (pending counts as 0).
 * @param {string|null} employeeUsernameOnly â€” if set, restrict to that staff memberâ€™s sales.
 */
async function computeChickenProfitSummary(employeeUsernameOnly, monthKey = null) {
  const today = todayDMY();
  const mk = monthKey || monthKeyFromDMY(today);
  const clearedCond = `LOWER(TRIM(COALESCE(cs.payment_status, 'pending'))) IN ('delivered','cleared')`;
  const baseJoin = `FROM chicken_sales cs
     INNER JOIN users u ON u.username = cs.created_by AND u.role = 'employee'`;
  const paramsToday = [today];
  let whereToday = `WHERE cs.date = ? AND ${clearedCond}`;
  if (employeeUsernameOnly) {
    whereToday += " AND cs.created_by = ?";
    paramsToday.push(employeeUsernameOnly);
  }
  const row = await get(
    `SELECT COALESCE(SUM(cs.quantity_birds * COALESCE(cs.margin_snap, 0)), 0) AS t ${baseJoin} ${whereToday}`,
    paramsToday
  );
  const paramsCum = [];
  let whereCum = `WHERE ${clearedCond}`;
  if (employeeUsernameOnly) {
    whereCum += " AND cs.created_by = ?";
    paramsCum.push(employeeUsernameOnly);
  }
  const cumRows = await all(
    `SELECT cs.quantity_birds, cs.margin_snap, cs.date ${baseJoin} ${whereCum}`,
    paramsCum
  );
  let cumulativeProfit = 0;
  for (const r of cumRows) {
    if (mk) {
      const rowMonth = monthKeyFromDMY(normalizeInventoryDate(r.date) || r.date);
      if (rowMonth !== mk) continue;
    }
    cumulativeProfit += (Number(r.quantity_birds) || 0) * (Number(r.margin_snap) || 0);
  }
  const todayProfit = Number(row?.t) || 0;
  return { todayProfit, cumulativeProfit, today, timeZone: AMANA_TZ };
}

async function reverseAndDeleteChickenSalesForCreator(creator) {
  const rows = await all("SELECT * FROM chicken_sales WHERE created_by = ?", [creator]);
  for (const row of rows) {
    await reverseChickenSaleProfitEffect(row);
    await applyChickenSaleFeedInventoryEffect(row, { reverse: true, skipRoleCheck: true });
  }
  const r = await run("DELETE FROM chicken_sales WHERE created_by = ?", [creator]);
  return r.changes || 0;
}

/**
 * Profit from bags sold: each bag adds profit_margin_per_bag to accumulated_profit when recordProfit is true
 * (pass-through / agent sales set recordProfit false). Returning stock reverses profit only when recordProfit is true.
 */
async function adjustInventoryBags({ brand, feedType, bagSize, deltaBags, recordProfit = true }) {
  const rows = await getInventoryRowsForProduct(brand, feedType, bagSize);
  if (!rows.length) {
    throw new Error("No matching feed inventory item found for this sale.");
  }
  const delta = Number(deltaBags);
  const now = new Date().toISOString();
  const available = rows.reduce((s, r) => s + Number(r.quantity_in_stock || 0), 0);

  if (delta >= 0) {
    const target = rows[rows.length - 1];
    const nextQty = Number(target.quantity_in_stock) + delta;
    const margin = Number(target.profit_margin_per_bag) || 0;
    const profitDelta = recordProfit ? -delta * margin : 0;
    const nextAccumulated = Number(target.accumulated_profit || 0) + profitDelta;
    const nextTotalStock = nextQty * Number(target.bag_size);
    await run(
      `UPDATE inventory
       SET quantity_in_stock = ?, total_stock = ?, accumulated_profit = ?, updated_at = ?
       WHERE id = ?`,
      [nextQty, nextTotalStock, nextAccumulated, now, target.id]
    );
    return;
  }

  const toSell = -delta;
  if (available < toSell) {
    throw new Error("Not enough bags in stock for this sale.");
  }
  let remaining = toSell;
  for (const row of rows) {
    if (remaining <= 0) break;
    const q = Number(row.quantity_in_stock || 0);
    if (q <= 0) continue;
    const take = Math.min(q, remaining);
    const nextQty = q - take;
    const margin = Number(row.profit_margin_per_bag) || 0;
    const profitDelta = recordProfit ? take * margin : 0;
    const nextAccumulated = Number(row.accumulated_profit || 0) + profitDelta;
    const nextTotalStock = nextQty * Number(row.bag_size);
    await run(
      `UPDATE inventory
       SET quantity_in_stock = ?, total_stock = ?, accumulated_profit = ?, updated_at = ?
       WHERE id = ?`,
      [nextQty, nextTotalStock, nextAccumulated, now, row.id]
    );
    remaining -= take;
  }
}

app.post("/api/login", async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: "Username and password are required." });
  }

  const user = await get("SELECT * FROM users WHERE username = ?", [username]);
  if (!user) return res.status(401).json({ error: "Invalid credentials." });

  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: "Invalid credentials." });

  const loginCfg = tenantLoginEnv(activeTenant());
  if (loginCfg.ownerOnly && user.role === "employee") {
    const tenantLabel =
      activeTenant() === "water-bills"
        ? "Water Bills"
        : activeTenant() === "electricity-bills"
          ? "Electricity Bills"
          : "This workspace";
    return res.status(403).json({ error: `${tenantLabel} is owner-only.` });
  }

  const token = jwt.sign(
    { userId: user.id, username: user.username, role: user.role, fullName: user.full_name },
    JWT_SECRET,
    { expiresIn: "7d" }
  );
  return res.json({ token, user: { username: user.username, role: user.role, fullName: user.full_name } });
});

app.post("/api/vehicle/login", async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: "Username and password are required." });
  }
  const user = await get("SELECT * FROM vehicle_users WHERE username = ?", [username]);
  if (!user) return res.status(401).json({ error: "Invalid credentials." });
  if (user.role !== "admin") return res.status(403).json({ error: "Vehicle inventory is admin-only." });
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: "Invalid credentials." });
  const token = jwt.sign(
    { userId: user.id, username: user.username, role: user.role, fullName: user.full_name, module: "vehicle" },
    JWT_SECRET,
    { expiresIn: "7d" }
  );
  return res.json({ token, user: { username: user.username, role: user.role, fullName: user.full_name } });
});

app.get("/api/vehicle/kax", vehicleAuth, async (_req, res) => {
  const rows = await all("SELECT * FROM vehicle_kax_entries ORDER BY id DESC");
  res.json(rows);
});

app.post("/api/vehicle/kax", vehicleAuth, async (req, res) => {
  const p = req.body;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  if (!description) return res.status(400).json({ error: "Description is required." });
  const moneyIn = Number(p.money_in);
  const moneyOut = Number(p.money_out);
  if (!Number.isFinite(moneyIn) || moneyIn < 0 || !Number.isFinite(moneyOut) || moneyOut < 0) {
    return res.status(400).json({ error: "Money In and Money Out must be valid non-negative numbers." });
  }
  await run(
    `INSERT INTO vehicle_kax_entries (date, description, money_in, money_out, created_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [dateCanon, description, moneyIn, moneyOut, req.vehicleUser.username, new Date().toISOString()]
  );
  res.json({ ok: true });
});

app.put("/api/vehicle/kax/:id", vehicleAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id < 1) return res.status(400).json({ error: "Invalid row id." });
  const current = await get("SELECT id FROM vehicle_kax_entries WHERE id = ?", [id]);
  if (!current) return res.status(404).json({ error: "Entry not found." });
  const p = req.body;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  if (!description) return res.status(400).json({ error: "Description is required." });
  const moneyIn = Number(p.money_in);
  const moneyOut = Number(p.money_out);
  if (!Number.isFinite(moneyIn) || moneyIn < 0 || !Number.isFinite(moneyOut) || moneyOut < 0) {
    return res.status(400).json({ error: "Money In and Money Out must be valid non-negative numbers." });
  }
  await run(
    `UPDATE vehicle_kax_entries
     SET date = ?, description = ?, money_in = ?, money_out = ?, updated_at = ?
     WHERE id = ?`,
    [dateCanon, description, moneyIn, moneyOut, new Date().toISOString(), id]
  );
  res.json({ ok: true });
});

app.delete("/api/vehicle/kax/:id", vehicleAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id < 1) return res.status(400).json({ error: "Invalid row id." });
  const result = await run("DELETE FROM vehicle_kax_entries WHERE id = ?", [id]);
  if (result.changes === 0) return res.status(404).json({ error: "Entry not found." });
  res.json({ ok: true });
});

/** Lets clients confirm the running server includes recent UI features (no auth). */
app.get("/api/app-version", (_req, res) => {
  res.json({ build: "2026-12-30-spark-plugs-portal", features: ["spark-plugs-portal"] });
});

/** Public product list (brands / feed types / bag sizes) — no auth so the UI can always populate dropdowns. */
app.get("/api/catalog", async (_req, res) => {
  await refreshCustomFeedCatalogCache();
  res.json(catalogForActiveTenant());
});

/** Owner: add a custom brand + feed type + bag size (also used to add another feed line to an existing brand). */
app.post("/api/catalog/feed", auth, allowRoles("owner"), async (req, res) => {
  const brand = String(req.body?.brand || "").trim();
  const feedType = String(req.body?.feed_type || "").trim();
  const bagSize = Number(req.body?.bag_size);
  const forceNewBrand = Boolean(req.body?.force_new_brand);
  if (!brand) return res.status(400).json({ error: "Brand name is required." });
  if (!feedType) return res.status(400).json({ error: "Feed type is required." });
  if (!Number.isFinite(bagSize) || bagSize <= 0) {
    return res.status(400).json({ error: "Bag size (kg) must be greater than zero." });
  }
  if (!normalizeBrand(brand)) return res.status(400).json({ error: "Brand name is required." });

  await refreshCustomFeedCatalogCache();
  const catalog = catalogForActiveTenant();

  // force_new_brand: use the typed name as its own brand key (case-insensitive exact match only).
  // Do NOT map "Acme" onto "Acme Feeds" — that blocked new brands that reuse Starter/Finisher.
  // Without force_new_brand: allow soft match via normalizeBrand (e.g. adding a feed line to Fugo Feeds).
  const exactKey = Object.keys(catalog).find((b) => b.toLowerCase() === brand.toLowerCase()) || null;
  const softKey = Object.keys(catalog).find((b) => normalizeBrand(b) === normalizeBrand(brand)) || null;
  const brandKey = forceNewBrand ? exactKey || brand : softKey || brand;
  const items = catalog[brandKey] || [];
  const lineExistsOnThisBrand = items.some(
    (i) => normalizeFeedType(i.type) === normalizeFeedType(feedType) && Number(i.bagSize) === bagSize
  );

  // Same brand + feed type + bag size: succeed idempotently (retry / re-save).
  // Different brands may all use Starter/Finisher at the same bag size.
  if (lineExistsOnThisBrand) {
    return res.json({
      ok: true,
      brand: brandKey,
      feed_type: feedType,
      bag_size: bagSize,
      catalog: catalogForActiveTenant(),
      already_existed: true,
    });
  }

  const nowIso = new Date().toISOString();
  await run(
    "INSERT INTO custom_feed_catalog (brand, feed_type, bag_size, created_by, created_at) VALUES (?, ?, ?, ?, ?)",
    [brandKey, feedType, bagSize, req.user.username, nowIso]
  );
  await refreshCustomFeedCatalogCache();
  res.json({
    ok: true,
    brand: brandKey,
    feed_type: feedType,
    bag_size: bagSize,
    catalog: catalogForActiveTenant(),
    already_existed: false,
  });
});

/** Cumulative profit from Sales Per Bags for the current calendar month. `today` is shop day for UI only. */
app.get("/api/sales/today-profit", auth, async (_req, res) => {
  try {
    const data = await computeCumulativeFeedBagSalesProfit();
    res.json(data);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not compute today's profit." });
  }
});

app.get("/api/inventory", auth, allowRoles("owner"), async (_req, res) => {
  const lineProfits = await cumulativeBagSalesProfitByInventoryLines();
  const passThroughBags = await passThroughBagTotalsByInventoryLines();
  const rows = await all("SELECT * FROM inventory ORDER BY id DESC");
  const keyOf = (r) => inventoryProfitKey(r.brand, r.feed_type, r.bag_size);
  const enriched = rows.map((r) => ({
    ...r,
    cumulative_bag_profit: lineProfits.get(keyOf(r)) || 0,
    bags_sold_pass_through: passThroughBags.get(keyOf(r)) || 0,
  }));
  const filtered = isTerryCessOrShopTenant()
    ? enriched.filter((r) => {
        const bOk = normalizeBrand(r.brand) === normalizeBrand("Sigma");
        const f = normalizeFeedType(r.feed_type);
        const fOk = f === normalizeFeedType("Starter") || f === normalizeFeedType("Finisher");
        return bOk && fOk;
      })
    : enriched;
  res.json(filtered);
});

/** Selling prices per inventory line (for employees to record sales at the ownerâ€™s prices). Ordered by id DESC to match stock lookup. */
app.get("/api/inventory/selling-prices", auth, allowRoles("owner", "employee"), async (_req, res) => {
  const rows = await all(
    "SELECT id, brand, feed_type, bag_size, buying_price, selling_price FROM inventory ORDER BY id DESC"
  );
  res.json(rows);
});

app.post("/api/inventory", auth, allowRoles("owner"), async (req, res) => {
  try {
    const payload = req.body;
    const bagSize = Number(payload.bag_size);
    const fromBagsBought =
      payload.bags_bought != null && String(payload.bags_bought).trim() !== ""
        ? Number(payload.bags_bought)
        : NaN;
    const addQty = Number.isFinite(fromBagsBought) && fromBagsBought >= 1 ? fromBagsBought : Number(payload.quantity_in_stock);
    const dateCanon = normalizeInventoryDate(payload.date);
    if (!dateCanon) {
      return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
    }

    if (!validateFeed(payload.brand, payload.feed_type, bagSize)) {
      return res.status(400).json({ error: "Invalid brand/feed type/bag size combination." });
    }
    if (!Number.isFinite(addQty) || addQty < 1) {
      return res.status(400).json({ error: "Bags bought must be at least 1 when adding stock (or legacy quantity in stock)." });
    }

    payload.buying_price = roundMoney(payload.buying_price);
    payload.selling_price = roundMoney(payload.selling_price);
    payload.profit_margin_per_bag = roundMoney(payload.profit_margin_per_bag);
    if (!Number.isFinite(payload.buying_price) || payload.buying_price < 0) {
      return res.status(400).json({ error: "Invalid buying price." });
    }
    if (!Number.isFinite(payload.selling_price) || payload.selling_price < 0) {
      return res.status(400).json({ error: "Invalid selling price." });
    }

    const margin = Number(payload.profit_margin_per_bag);
    const brandCanon = resolveBrandKey(payload.brand);
    const feedCanon =
      (catalogForActiveTenant()[brandCanon] || []).find(
        (i) => normalizeFeedType(i.type) === normalizeFeedType(payload.feed_type)
      )?.type || payload.feed_type;
    const now = new Date().toISOString();

    // Ufaray: update existing line directly so owner stock adds always reflect immediately.
    if (activeTenant() === "ufaray") {
      const current = await getInventoryItem(brandCanon, feedCanon, bagSize);
      if (current) {
        const nextQty = Number(current.quantity_in_stock || 0) + addQty;
        const nextAcc = Math.max(0, Number(current.accumulated_bags || 0) + addQty);
        const totalStock = bagSize * nextQty;
        const nextBagsBought = addQty;
        await run(
          `UPDATE inventory SET
           date = ?, brand = ?, feed_type = ?, bag_size = ?,
           quantity_in_stock = ?, cost_price = 0, buying_price = ?, selling_price = ?, total_stock = ?, reorder_level = ?,
           profit_margin_per_bag = ?, accumulated_profit = ?, accumulated_bags = ?, bags_bought = ?, updated_at = ?
           WHERE id = ?`,
          [
            dateCanon,
            brandCanon,
            feedCanon,
            bagSize,
            nextQty,
            Number(payload.buying_price),
            Number(payload.selling_price),
            totalStock,
            Number(payload.reorder_level),
            margin,
            Number(current.accumulated_profit || 0),
            nextAcc,
            nextBagsBought,
            now,
            current.id,
          ]
        );
        return res.json({ ok: true, merged: true, consolidated: false });
      }
      const totalStock = bagSize * addQty;
      await run(
        `INSERT INTO inventory
         (date, brand, feed_type, bag_size, quantity_in_stock, cost_price, buying_price, selling_price, total_stock, reorder_level,
          profit_margin_per_bag, accumulated_profit, accumulated_bags, bags_bought, created_by, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
        [
          dateCanon,
          brandCanon,
          feedCanon,
          bagSize,
          addQty,
          Number(payload.buying_price),
          Number(payload.selling_price),
          totalStock,
          Number(payload.reorder_level),
          margin,
          addQty,
          addQty,
          req.user.username,
          now,
        ]
      );
      return res.json({ ok: true, merged: false, consolidated: false });
    }

    const matches = await findInventoryRowsSameDayProduct(dateCanon, brandCanon, feedCanon, bagSize);

    if (matches.length > 0) {
      const keeper = matches[0];
      const otherIds = matches.slice(1).map((r) => r.id);
      const combinedQty = matches.reduce((s, r) => s + Number(r.quantity_in_stock || 0), 0) + addQty;
      const maxAccAmong = Math.max(0, ...matches.map((r) => Number(r.accumulated_bags ?? 0)));
      const combinedAccBags = maxAccAmong + addQty;
      const combinedBagsBought = matches.reduce((s, r) => s + Number(r.bags_bought || 0), 0) + addQty;
      const combinedProfit = matches.reduce((s, r) => s + Number(r.accumulated_profit || 0), 0);
      const totalStock = bagSize * combinedQty;
      await run(
        `UPDATE inventory SET
         date = ?, brand = ?, feed_type = ?, bag_size = ?,
         quantity_in_stock = ?, cost_price = 0, buying_price = ?, selling_price = ?, total_stock = ?, reorder_level = ?,
         profit_margin_per_bag = ?, accumulated_profit = ?, accumulated_bags = ?, bags_bought = ?, updated_at = ?
         WHERE id = ?`,
        [
          dateCanon,
          brandCanon,
          feedCanon,
          bagSize,
          combinedQty,
          Number(payload.buying_price),
          Number(payload.selling_price),
          totalStock,
          Number(payload.reorder_level),
          margin,
          combinedProfit,
          Math.max(0, combinedAccBags),
          Math.max(0, combinedBagsBought),
          now,
          keeper.id,
        ]
      );

      for (const oid of otherIds) {
        await run(`DELETE FROM inventory WHERE id = ?`, [oid]);
      }

      return res.json({ ok: true, merged: true });
    }

    /** New calendar day (or first save): roll prior stock into this line â€” qty = stock on hand + new bags; accumulated = prior running max + new bags. Employee sales only reduce quantity, never accumulated. */
    const allProduct = await getInventoryRowsForProduct(brandCanon, feedCanon, bagSize);
    const carryQty = allProduct.reduce((s, r) => s + Number(r.quantity_in_stock || 0), 0);
    const carryAcc =
      allProduct.length > 0 ? Math.max(...allProduct.map((r) => Number(r.accumulated_bags ?? 0))) : 0;
    const carryProfit = allProduct.reduce((s, r) => s + Number(r.accumulated_profit || 0), 0);
    const newQty = carryQty + addQty;
    const newAcc = carryAcc + addQty;
    const newBagsBought = addQty;
    const totalStock = bagSize * newQty;
    await run("BEGIN TRANSACTION");
    try {
      for (const r of allProduct) {
        await run(`DELETE FROM inventory WHERE id = ?`, [r.id]);
      }
      await run(
        `INSERT INTO inventory
    (date, brand, feed_type, bag_size, quantity_in_stock, cost_price, buying_price, selling_price, total_stock, reorder_level,
     profit_margin_per_bag, accumulated_profit, accumulated_bags, bags_bought, created_by, updated_at)
    VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          dateCanon,
          brandCanon,
          feedCanon,
          bagSize,
          newQty,
          Number(payload.buying_price),
          Number(payload.selling_price),
          totalStock,
          Number(payload.reorder_level),
          margin,
          carryProfit,
          newAcc,
          newBagsBought,
          req.user.username,
          now,
        ]
      );
      await run("COMMIT");
    } catch (txErr) {
      try {
        await run("ROLLBACK");
      } catch (_rollbackErr) {
        // ignore
      }
      throw txErr;
    }

    res.json({ ok: true, merged: false, consolidated: allProduct.length > 0 });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not save inventory." });
  }
});

app.put("/api/inventory/:id", auth, allowRoles("owner"), async (req, res) => {
  try {
    const payload = req.body;
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id < 1) {
      return res.status(400).json({ error: "Invalid inventory id." });
    }

    const bagSize = Number(payload.bag_size);
    const quantityBase = Math.floor(Number(payload.quantity_in_stock));
    if (!Number.isFinite(quantityBase) || quantityBase < 0) {
      return res.status(400).json({ error: "Quantity in stock must be a valid non-negative integer." });
    }

    if (!validateFeed(payload.brand, payload.feed_type, bagSize)) {
      return res.status(400).json({ error: "Invalid brand/feed type/bag size combination." });
    }

    payload.buying_price = roundMoney(payload.buying_price);
    payload.selling_price = roundMoney(payload.selling_price);
    payload.profit_margin_per_bag = roundMoney(payload.profit_margin_per_bag);
    if (!Number.isFinite(payload.buying_price) || payload.buying_price < 0) {
      return res.status(400).json({ error: "Invalid buying price." });
    }
    if (!Number.isFinite(payload.selling_price) || payload.selling_price < 0) {
      return res.status(400).json({ error: "Invalid selling price." });
    }

    const existing = await get(
      "SELECT accumulated_profit, quantity_in_stock, COALESCE(accumulated_bags, 0) AS accumulated_bags, COALESCE(bags_bought, 0) AS bags_bought FROM inventory WHERE id = ?",
      [id]
    );
    if (!existing) {
      return res.status(404).json({ error: "Inventory record not found." });
    }

    const margin = Number(payload.profit_margin_per_bag);
    const existingBought = Math.max(0, Math.floor(Number(existing.bags_bought || 0)));

    let quantity = quantityBase;
    let nextAccumulatedBags = Math.max(0, Number(existing.accumulated_bags || 0));
    if (payload.accumulated_bags != null) {
      const a = Math.floor(Number(payload.accumulated_bags));
      if (!Number.isFinite(a) || a < 0) {
        return res.status(400).json({ error: "Accumulated bags must be a valid non-negative integer." });
      }
      nextAccumulatedBags = a;
    }
    let nextBagsBought = existingBought;
    if (payload.bags_bought != null) {
      const b = Math.floor(Number(payload.bags_bought));
      if (!Number.isFinite(b) || b < 0) {
        return res.status(400).json({ error: "Bags bought must be a valid non-negative integer." });
      }
      // bags_bought is a per-record value. Apply delta to the visible form base values.
      const delta = b - existingBought;
      quantity = Math.max(0, quantityBase + delta);
      nextAccumulatedBags = Math.max(0, nextAccumulatedBags + delta);
      nextBagsBought = b;
    }
    const totalStock = bagSize * quantity;

    const dateCanon = normalizeInventoryDate(payload.date);
    if (!dateCanon) {
      return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
    }
    const brandCanon = resolveBrandKey(payload.brand);
    const feedCanon =
      (catalogForActiveTenant()[brandCanon] || []).find(
        (i) => normalizeFeedType(i.type) === normalizeFeedType(payload.feed_type)
      )?.type || payload.feed_type;

    const result = await run(
      `UPDATE inventory SET
      date = ?, brand = ?, feed_type = ?, bag_size = ?, quantity_in_stock = ?,
      cost_price = 0, buying_price = ?, selling_price = ?, total_stock = ?, reorder_level = ?,
      profit_margin_per_bag = ?, accumulated_profit = ?, accumulated_bags = ?, bags_bought = ?, updated_at = ?
    WHERE id = ?`,
      [
        dateCanon,
        brandCanon,
        feedCanon,
        bagSize,
        quantity,
        Number(payload.buying_price),
        Number(payload.selling_price),
        totalStock,
        Number(payload.reorder_level),
        margin,
        Number(existing.accumulated_profit || 0),
        nextAccumulatedBags,
        nextBagsBought,
        new Date().toISOString(),
        id,
      ]
    );
    if (result.changes === 0) {
      return res.status(404).json({ error: "Inventory record not found." });
    }
    res.json({ ok: true });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not update inventory." });
  }
});

app.delete("/api/inventory/:id", auth, allowRoles("owner"), async (req, res) => {
  await run("DELETE FROM inventory WHERE id = ?", [Number(req.params.id)]);
  res.json({ ok: true });
});

app.get("/api/feeders-drinkers/catalog", auth, allowRoles("owner", "employee"), async (_req, res) => {
  res.json(await getEffectiveFeedersDrinkersCatalog());
});

app.post("/api/feeders-drinkers/catalog", auth, allowRoles("owner"), async (req, res) => {
  const name = String(req.body?.name || "").trim();
  if (!name) return res.status(400).json({ error: "Item name is required." });
  const itemType = String(req.body?.item_type || "feeder").trim();
  const catalog = await getEffectiveFeedersDrinkersCatalog();
  if (catalog.some((i) => normalizeInventoryItemName(i.name) === normalizeInventoryItemName(name))) {
    return res.status(400).json({ error: "An item with that name already exists." });
  }
  const nowIso = new Date().toISOString();
  await run(
    "INSERT INTO custom_catalog_items (category, name, item_type, created_by, created_at) VALUES (?, ?, ?, ?, ?)",
    ["feeders-drinkers", name, itemType, req.user.username, nowIso]
  );
  res.json({ ok: true, name });
});

app.get("/api/feeders-drinkers", auth, allowRoles("owner", "employee"), async (_req, res) => {
  const rows = await all("SELECT * FROM feeders_drinkers_inventory ORDER BY id DESC");
  res.json(rows);
});

async function getFeedersDrinkersRowsForItem(itemName) {
  return await all("SELECT * FROM feeders_drinkers_inventory WHERE item_name = ? ORDER BY id ASC", [itemName]);
}

async function getFeedersDrinkersCurrentLine(itemName) {
  const rows = await all("SELECT * FROM feeders_drinkers_inventory WHERE item_name = ? ORDER BY id DESC", [itemName]);
  return rows.length ? rows[0] : null;
}

async function rebuildFeedersDrinkersAccumulatedProfitForMonth(monthKey) {
  if (!monthKey) return;
  const items = await all("SELECT DISTINCT item_name FROM feeders_drinkers_inventory");
  for (const { item_name } of items) {
    const line = await getFeedersDrinkersCurrentLine(item_name);
    if (!line) continue;
    const margin = Number(line.profit_margin) || 0;
    const sales = await all("SELECT date, quantity_sold, through_party FROM feeders_drinkers_sales WHERE item_name = ?", [
      item_name,
    ]);
    let profit = 0;
    for (const sale of sales) {
      if (normalizeThroughParty(sale.through_party) != null) continue;
      const saleMonth = monthKeyFromDMY(normalizeInventoryDate(sale.date) || sale.date);
      if (saleMonth !== monthKey) continue;
      profit += (Number(sale.quantity_sold) || 0) * margin;
    }
    await run("UPDATE feeders_drinkers_inventory SET accumulated_profit = ?, updated_at = ? WHERE id = ?", [
      roundMoney(profit),
      new Date().toISOString(),
      line.id,
    ]);
  }
}

async function migrateFeedersDrinkersInventorySyncIfNeeded() {
  const key = "feeders_drinkers_inventory_sync_v1";
  const done = await get("SELECT value FROM app_meta WHERE key = ?", [key]);
  if (done?.value === "1") return;

  const items = await all("SELECT DISTINCT item_name FROM feeders_drinkers_inventory");
  const nowIso = new Date().toISOString();
  for (const { item_name } of items) {
    const rows = await getFeedersDrinkersRowsForItem(item_name);
    if (!rows.length) continue;

    const soldAgg = await get(
      "SELECT COALESCE(SUM(quantity_sold), 0) AS t FROM feeders_drinkers_sales WHERE item_name = ?",
      [item_name]
    );
    const totalSold = Number(soldAgg?.t || 0);
    const keep = rows[rows.length - 1];

    let totalReceived = 0;
    for (const row of rows) {
      totalReceived = Math.max(totalReceived, Number(row.accumulated_stock || 0));
    }
    const currentSum = rows.reduce((s, row) => s + Number(row.quantity_in_stock || 0), 0);
    if (totalReceived <= 0) {
      totalReceived = currentSum + totalSold;
    }

    const expectedQty = Math.max(0, totalReceived - totalSold);
    await run(
      "UPDATE feeders_drinkers_inventory SET quantity_in_stock = ?, accumulated_stock = ?, updated_at = ? WHERE id = ?",
      [expectedQty, totalReceived, nowIso, keep.id]
    );
    for (const row of rows) {
      if (Number(row.id) !== Number(keep.id)) {
        await run("DELETE FROM feeders_drinkers_inventory WHERE id = ?", [row.id]);
      }
    }
  }

  await rebuildFeedersDrinkersAccumulatedProfitForMonth(monthKeyFromDMY(todayDMY()));
  await run(`INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)`, [key, "1"]);
}

async function adjustFeedersDrinkersStock(itemName, deltaQty, recordProfit = true) {
  const rows = await getFeedersDrinkersRowsForItem(itemName);
  if (!rows.length) throw new Error("No stock record found for this item.");
  const delta = Number(deltaQty);
  if (!Number.isFinite(delta)) throw new Error("Invalid quantity.");
  const nowIso = new Date().toISOString();
  if (delta >= 0) {
    const target = rows[rows.length - 1];
    const nextQty = Number(target.quantity_in_stock || 0) + delta;
    const margin = Number(target.profit_margin || 0);
    const profitDelta = recordProfit ? -delta * margin : 0;
    const nextAccumulatedProfit = Number(target.accumulated_profit || 0) + profitDelta;
    await run("UPDATE feeders_drinkers_inventory SET quantity_in_stock = ?, accumulated_profit = ?, updated_at = ? WHERE id = ?", [
      nextQty,
      nextAccumulatedProfit,
      nowIso,
      target.id,
    ]);
    return;
  }
  let remaining = -delta;
  const available = rows.reduce((s, r) => s + Number(r.quantity_in_stock || 0), 0);
  if (available < remaining) throw new Error("Not enough stock for this sale.");
  for (const row of rows) {
    if (remaining <= 0) break;
    const q = Number(row.quantity_in_stock || 0);
    if (q <= 0) continue;
    const take = Math.min(q, remaining);
    const margin = Number(row.profit_margin || 0);
    const profitDelta = recordProfit ? take * margin : 0;
    const nextAccumulatedProfit = Number(row.accumulated_profit || 0) + profitDelta;
    await run("UPDATE feeders_drinkers_inventory SET quantity_in_stock = ?, accumulated_profit = ?, updated_at = ? WHERE id = ?", [
      q - take,
      nextAccumulatedProfit,
      nowIso,
      row.id,
    ]);
    remaining -= take;
  }
}

app.get("/api/feeders-drinkers/employee-items", auth, allowRoles("employee"), async (_req, res) => {
  const rows = await all(
    `SELECT item_name,
            MAX(item_type) AS item_type,
            MAX(capacity_liters) AS capacity_liters,
            COALESCE(SUM(quantity_in_stock), 0) AS quantity_in_stock
     FROM feeders_drinkers_inventory
     WHERE TRIM(COALESCE(item_name, '')) <> ''
     GROUP BY item_name
     ORDER BY item_name ASC`
  );
  res.json(rows);
});

app.get("/api/feeders-drinkers/sales", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (req.user.role === "owner") {
    const rows = await all("SELECT * FROM feeders_drinkers_sales ORDER BY id DESC");
    return res.json(rows);
  }
  const rows = await all("SELECT * FROM feeders_drinkers_sales WHERE created_by = ? ORDER BY id DESC", [req.user.username]);
  return res.json(rows);
});

app.post("/api/feeders-drinkers/sales", auth, allowRoles("employee"), async (req, res) => {
  const p = req.body;
  const throughParty = normalizeThroughParty(p.through_party);
  const isThrough = throughParty != null;
  const passThroughStatus = isThrough ? normalizePassThroughStatus(p.pass_through_status) : null;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  if (!employeeSaleDateAllowed(req, res, p.date)) return;
  const item = await resolveFeederDrinkerItem(p.item_name);
  if (!item) return res.status(400).json({ error: "Invalid feeder/drinker item." });
  const qty = Number(p.quantity_sold);
  if (!Number.isFinite(qty) || qty < 1) {
    return res.status(400).json({ error: "Quantity sold must be at least 1." });
  }
  const line = await getFeedersDrinkersCurrentLine(item.name);
  if (!line) {
    return res.status(400).json({ error: "No inventory record found for this item." });
  }
  const selling = Number(line.selling_price);
  const buying = Number(line.buying_price);
  if (!Number.isFinite(selling) || selling < 0 || !Number.isFinite(buying) || buying < 0) {
    return res.status(400).json({ error: "Prices are not set for this item." });
  }
  const price = isThrough ? buying : selling;
  try {
    await adjustFeedersDrinkersStock(item.name, -Math.floor(qty), !isThrough);
  } catch (err) {
    return res.status(400).json({ error: err.message || "Could not process sale." });
  }
  const nowIso = new Date().toISOString();
  const quantitySold = Math.floor(qty);
  const total = quantitySold * price;
  await run(
    `INSERT INTO feeders_drinkers_sales
    (date, item_name, quantity_sold, price_per_item, total_amount, through_party, pass_through_status, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [dateCanon, item.name, quantitySold, price, total, throughParty, passThroughStatus, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true });
});

app.put("/api/feeders-drinkers/sales/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const id = Number(req.params.id);
  const current =
    req.user.role === "employee"
      ? await get("SELECT * FROM feeders_drinkers_sales WHERE id = ? AND created_by = ?", [id, req.user.username])
      : await get("SELECT * FROM feeders_drinkers_sales WHERE id = ?", [id]);
  if (!current) return res.status(404).json({ error: "Sale not found." });
  const p = req.body;
  const throughParty = normalizeThroughParty(p.through_party);
  const isThrough = throughParty != null;
  const passThroughStatus = isThrough
    ? normalizePassThroughStatus(p.pass_through_status ?? current.pass_through_status)
    : null;
  const wasThrough = normalizeThroughParty(current.through_party) != null;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  // Allow editing historical records without blocking by current shop day.
  const item = await resolveFeederDrinkerItem(p.item_name);
  if (!item) return res.status(400).json({ error: "Invalid feeder/drinker item." });
  const qty = Math.floor(Number(p.quantity_sold));
  if (!Number.isFinite(qty) || qty < 1) return res.status(400).json({ error: "Quantity sold must be at least 1." });
  const invLine = await getFeedersDrinkersCurrentLine(item.name);
  if (!invLine) return res.status(400).json({ error: "No inventory record found for this item." });
  const selling = Number(invLine.selling_price);
  const buying = Number(invLine.buying_price);
  if (!Number.isFinite(selling) || selling < 0 || !Number.isFinite(buying) || buying < 0) {
    return res.status(400).json({ error: "Prices are not set for this item." });
  }
  const price = isThrough ? buying : selling;
  try {
    await run("BEGIN TRANSACTION");
    await adjustFeedersDrinkersStock(current.item_name, Number(current.quantity_sold), !wasThrough);
    await adjustFeedersDrinkersStock(item.name, -qty, !isThrough);
    await run(
      `UPDATE feeders_drinkers_sales
       SET date = ?, item_name = ?, quantity_sold = ?, price_per_item = ?, total_amount = ?, through_party = ?, pass_through_status = ?, updated_at = ?
       WHERE id = ?`,
      [dateCanon, item.name, qty, price, qty * price, throughParty, passThroughStatus, new Date().toISOString(), id]
    );
    await run("COMMIT");
  } catch (err) {
    try { await run("ROLLBACK"); } catch (_e) {}
    return res.status(400).json({ error: err.message || "Could not update sale." });
  }
  res.json({ ok: true });
});

app.delete("/api/feeders-drinkers/sales/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const id = Number(req.params.id);
  const current =
    req.user.role === "employee"
      ? await get("SELECT * FROM feeders_drinkers_sales WHERE id = ? AND created_by = ?", [id, req.user.username])
      : await get("SELECT * FROM feeders_drinkers_sales WHERE id = ?", [id]);
  if (!current) return res.status(404).json({ error: "Sale not found." });
  try {
    const wasThrough = normalizeThroughParty(current.through_party) != null;
    await adjustFeedersDrinkersStock(current.item_name, Number(current.quantity_sold), !wasThrough);
  } catch (err) {
    return res.status(400).json({ error: err.message || "Could not delete sale." });
  }
  await run("DELETE FROM feeders_drinkers_sales WHERE id = ?", [id]);
  res.json({ ok: true });
});

app.put("/api/feeders-drinkers/sales/:id/pass-through-status", auth, allowRoles("owner"), async (req, res) => {
  const id = Number(req.params.id);
  const row = await get("SELECT * FROM feeders_drinkers_sales WHERE id = ?", [id]);
  if (!row) return res.status(404).json({ error: "Sale not found." });
  if (normalizeThroughParty(row.through_party) == null) {
    return res.status(400).json({ error: "Only pass-through sales have status." });
  }
  const status = normalizePassThroughStatus(req.body?.status);
  await run("UPDATE feeders_drinkers_sales SET pass_through_status = ?, updated_at = ? WHERE id = ?", [
    status,
    new Date().toISOString(),
    id,
  ]);
  res.json({ ok: true });
});

app.post("/api/feeders-drinkers", auth, allowRoles("owner"), async (req, res) => {
  const p = req.body;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const item = await resolveFeederDrinkerItem(p.item_name);
  if (!item) return res.status(400).json({ error: "Invalid feeder/drinker item." });
  const quantity = Number(p.quantity_in_stock);
  const buying = Number(p.buying_price);
  const selling = Number(p.selling_price);
  const margin = Number(p.profit_margin);
  const reorder = Number(p.reorder_level);
  if (!Number.isFinite(quantity) || quantity < 0) {
    return res.status(400).json({ error: "Quantity in stock must be zero or greater." });
  }
  if (!Number.isFinite(buying) || buying < 0 || !Number.isFinite(selling) || selling < 0) {
    return res.status(400).json({ error: "Buying and selling price must be valid non-negative numbers." });
  }
  if (!Number.isFinite(reorder) || reorder < 0) {
    return res.status(400).json({ error: "Reorder level must be zero or greater." });
  }
  if (!Number.isFinite(margin) || margin < 0) {
    return res.status(400).json({ error: "Profit margin must be zero or greater." });
  }
  const qtyAdd = Math.floor(quantity);
  const existing = await get("SELECT * FROM feeders_drinkers_inventory WHERE item_name = ? ORDER BY id DESC LIMIT 1", [item.name]);
  if (existing) {
    await run(
      `UPDATE feeders_drinkers_inventory SET
       date = ?, item_type = ?, capacity_liters = ?, quantity_in_stock = ?, accumulated_stock = ?, buying_price = ?, selling_price = ?, profit_margin = ?, reorder_level = ?, updated_at = ?
       WHERE id = ?`,
      [
        dateCanon,
        item.item_type,
        item.capacity_liters,
        Number(existing.quantity_in_stock || 0) + qtyAdd,
        Number(existing.accumulated_stock || 0) + qtyAdd,
        buying,
        selling,
        margin,
        Math.floor(reorder),
        new Date().toISOString(),
        existing.id,
      ]
    );
  } else {
    await run(
      `INSERT INTO feeders_drinkers_inventory
      (date, item_name, item_type, capacity_liters, quantity_in_stock, accumulated_stock, buying_price, selling_price, profit_margin, accumulated_profit, reorder_level, created_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [
        dateCanon,
        item.name,
        item.item_type,
        item.capacity_liters,
        qtyAdd,
        qtyAdd,
        buying,
        selling,
        margin,
        Math.floor(reorder),
        req.user.username,
        new Date().toISOString(),
      ]
    );
  }
  res.json({ ok: true });
});

app.put("/api/feeders-drinkers/:id", auth, allowRoles("owner"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id < 1) return res.status(400).json({ error: "Invalid inventory id." });
  const p = req.body;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const item = await resolveFeederDrinkerItem(p.item_name);
  if (!item) return res.status(400).json({ error: "Invalid feeder/drinker item." });
  const quantity = Number(p.quantity_in_stock);
  const buying = Number(p.buying_price);
  const selling = Number(p.selling_price);
  const margin = Number(p.profit_margin);
  const reorder = Number(p.reorder_level);
  if (!Number.isFinite(quantity) || quantity < 0) {
    return res.status(400).json({ error: "Quantity in stock must be zero or greater." });
  }
  if (!Number.isFinite(buying) || buying < 0 || !Number.isFinite(selling) || selling < 0) {
    return res.status(400).json({ error: "Buying and selling price must be valid non-negative numbers." });
  }
  if (!Number.isFinite(reorder) || reorder < 0) {
    return res.status(400).json({ error: "Reorder level must be zero or greater." });
  }
  if (!Number.isFinite(margin) || margin < 0) {
    return res.status(400).json({ error: "Profit margin must be zero or greater." });
  }
  const existing = await get(
    "SELECT quantity_in_stock, COALESCE(accumulated_stock, 0) AS accumulated_stock FROM feeders_drinkers_inventory WHERE id = ?",
    [id]
  );
  if (!existing) return res.status(404).json({ error: "Inventory record not found." });
  const nextQty = Math.floor(quantity);
  const oldQty = Number(existing.quantity_in_stock || 0);
  const addOnly = Math.max(0, nextQty - oldQty);
  const nextAccumulated = Number(existing.accumulated_stock || 0) + addOnly;
  const result = await run(
    `UPDATE feeders_drinkers_inventory SET
      date = ?, item_name = ?, item_type = ?, capacity_liters = ?, quantity_in_stock = ?, accumulated_stock = ?, buying_price = ?, selling_price = ?, profit_margin = ?, reorder_level = ?, updated_at = ?
     WHERE id = ?`,
    [
      dateCanon,
      item.name,
      item.item_type,
      item.capacity_liters,
      nextQty,
      nextAccumulated,
      buying,
      selling,
      margin,
      Math.floor(reorder),
      new Date().toISOString(),
      id,
    ]
  );
  if (result.changes === 0) return res.status(404).json({ error: "Inventory record not found." });
  res.json({ ok: true });
});

app.delete("/api/feeders-drinkers/:id", auth, allowRoles("owner"), async (req, res) => {
  const result = await run("DELETE FROM feeders_drinkers_inventory WHERE id = ?", [Number(req.params.id)]);
  if (result.changes === 0) return res.status(404).json({ error: "Inventory record not found." });
  res.json({ ok: true });
});

app.get("/api/medicaments/catalog", auth, allowRoles("owner", "employee"), async (_req, res) => {
  res.json(await getEffectiveMedicamentsCatalog());
});

app.post("/api/medicaments/catalog", auth, allowRoles("owner"), async (req, res) => {
  const name = String(req.body?.name || "").trim();
  if (!name) return res.status(400).json({ error: "Item name is required." });
  const catalog = await getEffectiveMedicamentsCatalog();
  if (catalog.some((i) => normalizeInventoryItemName(i) === normalizeInventoryItemName(name))) {
    return res.status(400).json({ error: "An item with that name already exists." });
  }
  const nowIso = new Date().toISOString();
  await run(
    "INSERT INTO custom_catalog_items (category, name, item_type, created_by, created_at) VALUES (?, ?, ?, ?, ?)",
    ["medicaments", name, "medicament", req.user.username, nowIso]
  );
  res.json({ ok: true, name });
});

app.get("/api/medicaments", auth, allowRoles("owner", "employee"), async (_req, res) => {
  const rows = await all("SELECT * FROM medicaments_inventory ORDER BY id DESC");
  res.json(rows);
});

async function getMedicamentsRowsForItem(itemName) {
  return await all("SELECT * FROM medicaments_inventory WHERE item_name = ? ORDER BY id ASC", [itemName]);
}

async function getMedicamentsCurrentLine(itemName) {
  const rows = await all("SELECT * FROM medicaments_inventory WHERE item_name = ? ORDER BY id DESC", [itemName]);
  return rows.length ? rows[0] : null;
}

async function adjustMedicamentsStock(itemName, deltaQty, recordProfit = true) {
  const rows = await getMedicamentsRowsForItem(itemName);
  if (!rows.length) throw new Error("No stock record found for this item.");
  const delta = Number(deltaQty);
  if (!Number.isFinite(delta)) throw new Error("Invalid quantity.");
  const nowIso = new Date().toISOString();
  if (delta >= 0) {
    const target = rows[rows.length - 1];
    const nextQty = Number(target.quantity_in_stock || 0) + delta;
    const margin = Number(target.profit_margin || 0);
    const profitDelta = recordProfit ? -delta * margin : 0;
    const nextAccumulatedProfit = Number(target.accumulated_profit || 0) + profitDelta;
    await run("UPDATE medicaments_inventory SET quantity_in_stock = ?, accumulated_profit = ?, updated_at = ? WHERE id = ?", [
      nextQty,
      nextAccumulatedProfit,
      nowIso,
      target.id,
    ]);
    return;
  }
  let remaining = -delta;
  const available = rows.reduce((s, r) => s + Number(r.quantity_in_stock || 0), 0);
  if (available < remaining) throw new Error("Not enough stock for this sale.");
  for (const row of rows) {
    if (remaining <= 0) break;
    const q = Number(row.quantity_in_stock || 0);
    if (q <= 0) continue;
    const take = Math.min(q, remaining);
    const margin = Number(row.profit_margin || 0);
    const profitDelta = recordProfit ? take * margin : 0;
    const nextAccumulatedProfit = Number(row.accumulated_profit || 0) + profitDelta;
    await run("UPDATE medicaments_inventory SET quantity_in_stock = ?, accumulated_profit = ?, updated_at = ? WHERE id = ?", [
      q - take,
      nextAccumulatedProfit,
      nowIso,
      row.id,
    ]);
    remaining -= take;
  }
}

app.get("/api/medicaments/employee-items", auth, allowRoles("employee"), async (_req, res) => {
  const rows = await all(
    `SELECT item_name, COALESCE(SUM(quantity_in_stock), 0) AS quantity_in_stock
     FROM medicaments_inventory
     GROUP BY item_name
     HAVING COALESCE(SUM(quantity_in_stock), 0) > 0
     ORDER BY item_name ASC`
  );
  res.json(rows);
});

app.get("/api/medicaments/sales", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (req.user.role === "owner") {
    const rows = await all("SELECT * FROM medicaments_sales ORDER BY id DESC");
    return res.json(rows);
  }
  const rows = await all("SELECT * FROM medicaments_sales WHERE created_by = ? ORDER BY id DESC", [req.user.username]);
  return res.json(rows);
});

app.post("/api/medicaments/sales", auth, allowRoles("employee"), async (req, res) => {
  const p = req.body;
  const throughParty = normalizeThroughParty(p.through_party);
  const isThrough = throughParty != null;
  const passThroughStatus = isThrough ? normalizePassThroughStatus(p.pass_through_status) : null;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  if (!employeeSaleDateAllowed(req, res, p.date)) return;
  const item = await resolveMedicamentItem(p.item_name);
  if (!item) return res.status(400).json({ error: "Invalid medicament item." });
  const qty = Math.floor(Number(p.quantity_sold));
  if (!Number.isFinite(qty) || qty < 1) return res.status(400).json({ error: "Quantity sold must be at least 1." });
  const invLine = await getMedicamentsCurrentLine(item);
  if (!invLine) return res.status(400).json({ error: "No inventory record found for this item." });
  const selling = Number(invLine.selling_price);
  const buying = Number(invLine.buying_price);
  if (!Number.isFinite(selling) || selling < 0 || !Number.isFinite(buying) || buying < 0) {
    return res.status(400).json({ error: "Prices are not set for this item." });
  }
  const price = isThrough ? buying : selling;
  try {
    await adjustMedicamentsStock(item, -qty, !isThrough);
  } catch (err) {
    return res.status(400).json({ error: err.message || "Could not process sale." });
  }
  const nowIso = new Date().toISOString();
  await run(
    `INSERT INTO medicaments_sales
    (date, item_name, quantity_sold, price_per_item, total_amount, through_party, pass_through_status, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [dateCanon, item, qty, price, qty * price, throughParty, passThroughStatus, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true });
});

app.put("/api/medicaments/sales/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const id = Number(req.params.id);
  const current =
    req.user.role === "employee"
      ? await get("SELECT * FROM medicaments_sales WHERE id = ? AND created_by = ?", [id, req.user.username])
      : await get("SELECT * FROM medicaments_sales WHERE id = ?", [id]);
  if (!current) return res.status(404).json({ error: "Sale not found." });
  const p = req.body;
  const throughParty = normalizeThroughParty(p.through_party);
  const isThrough = throughParty != null;
  const passThroughStatus = isThrough
    ? normalizePassThroughStatus(p.pass_through_status ?? current.pass_through_status)
    : null;
  const wasThrough = normalizeThroughParty(current.through_party) != null;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  // Allow editing historical records without blocking by current shop day.
  const item = await resolveMedicamentItem(p.item_name);
  if (!item) return res.status(400).json({ error: "Invalid medicament item." });
  const qty = Math.floor(Number(p.quantity_sold));
  if (!Number.isFinite(qty) || qty < 1) return res.status(400).json({ error: "Quantity sold must be at least 1." });
  const invLine = await getMedicamentsCurrentLine(item);
  if (!invLine) return res.status(400).json({ error: "No inventory record found for this item." });
  const selling = Number(invLine.selling_price);
  const buying = Number(invLine.buying_price);
  if (!Number.isFinite(selling) || selling < 0 || !Number.isFinite(buying) || buying < 0) {
    return res.status(400).json({ error: "Prices are not set for this item." });
  }
  const price = isThrough ? buying : selling;
  try {
    await run("BEGIN TRANSACTION");
    await adjustMedicamentsStock(current.item_name, Number(current.quantity_sold), !wasThrough);
    await adjustMedicamentsStock(item, -qty, !isThrough);
    await run(
      `UPDATE medicaments_sales
       SET date = ?, item_name = ?, quantity_sold = ?, price_per_item = ?, total_amount = ?, through_party = ?, pass_through_status = ?, updated_at = ?
       WHERE id = ?`,
      [dateCanon, item, qty, price, qty * price, throughParty, passThroughStatus, new Date().toISOString(), id]
    );
    await run("COMMIT");
  } catch (err) {
    try { await run("ROLLBACK"); } catch (_e) {}
    return res.status(400).json({ error: err.message || "Could not update sale." });
  }
  res.json({ ok: true });
});

app.delete("/api/medicaments/sales/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const id = Number(req.params.id);
  const current =
    req.user.role === "employee"
      ? await get("SELECT * FROM medicaments_sales WHERE id = ? AND created_by = ?", [id, req.user.username])
      : await get("SELECT * FROM medicaments_sales WHERE id = ?", [id]);
  if (!current) return res.status(404).json({ error: "Sale not found." });
  try {
    const wasThrough = normalizeThroughParty(current.through_party) != null;
    await adjustMedicamentsStock(current.item_name, Number(current.quantity_sold), !wasThrough);
  } catch (err) {
    return res.status(400).json({ error: err.message || "Could not delete sale." });
  }
  await run("DELETE FROM medicaments_sales WHERE id = ?", [id]);
  res.json({ ok: true });
});

app.put("/api/medicaments/sales/:id/pass-through-status", auth, allowRoles("owner"), async (req, res) => {
  const id = Number(req.params.id);
  const row = await get("SELECT * FROM medicaments_sales WHERE id = ?", [id]);
  if (!row) return res.status(404).json({ error: "Sale not found." });
  if (normalizeThroughParty(row.through_party) == null) {
    return res.status(400).json({ error: "Only pass-through sales have status." });
  }
  const status = normalizePassThroughStatus(req.body?.status);
  await run("UPDATE medicaments_sales SET pass_through_status = ?, updated_at = ? WHERE id = ?", [
    status,
    new Date().toISOString(),
    id,
  ]);
  res.json({ ok: true });
});

app.post("/api/medicaments", auth, allowRoles("owner"), async (req, res) => {
  const p = req.body;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const item = await resolveMedicamentItem(p.item_name);
  if (!item) return res.status(400).json({ error: "Invalid medicament item." });
  const quantity = Number(p.quantity_in_stock);
  const buying = Number(p.buying_price);
  const selling = Number(p.selling_price);
  const margin = Number(p.profit_margin);
  const reorder = Number(p.reorder_level);
  if (!Number.isFinite(quantity) || quantity < 0) {
    return res.status(400).json({ error: "Quantity in stock must be zero or greater." });
  }
  if (!Number.isFinite(buying) || buying < 0 || !Number.isFinite(selling) || selling < 0) {
    return res.status(400).json({ error: "Buying and selling price must be valid non-negative numbers." });
  }
  if (!Number.isFinite(reorder) || reorder < 0) {
    return res.status(400).json({ error: "Reorder level must be zero or greater." });
  }
  if (!Number.isFinite(margin) || margin < 0) {
    return res.status(400).json({ error: "Profit margin must be zero or greater." });
  }
  const qtyAdd = Math.floor(quantity);
  const existing = await get("SELECT * FROM medicaments_inventory WHERE item_name = ? ORDER BY id DESC LIMIT 1", [item]);
  if (existing) {
    await run(
      `UPDATE medicaments_inventory SET
       date = ?, quantity_in_stock = ?, accumulated_stock = ?, buying_price = ?, selling_price = ?, profit_margin = ?, reorder_level = ?, updated_at = ?
       WHERE id = ?`,
      [
        dateCanon,
        Number(existing.quantity_in_stock || 0) + qtyAdd,
        Number(existing.accumulated_stock || 0) + qtyAdd,
        buying,
        selling,
        margin,
        Math.floor(reorder),
        new Date().toISOString(),
        existing.id,
      ]
    );
  } else {
    await run(
      `INSERT INTO medicaments_inventory
      (date, item_name, quantity_in_stock, accumulated_stock, buying_price, selling_price, profit_margin, accumulated_profit, reorder_level, created_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [
        dateCanon,
        item,
        qtyAdd,
        qtyAdd,
        buying,
        selling,
        margin,
        Math.floor(reorder),
        req.user.username,
        new Date().toISOString(),
      ]
    );
  }
  res.json({ ok: true });
});

app.put("/api/medicaments/:id", auth, allowRoles("owner"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id < 1) return res.status(400).json({ error: "Invalid inventory id." });
  const p = req.body;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const item = await resolveMedicamentItem(p.item_name);
  if (!item) return res.status(400).json({ error: "Invalid medicament item." });
  const quantity = Number(p.quantity_in_stock);
  const buying = Number(p.buying_price);
  const selling = Number(p.selling_price);
  const margin = Number(p.profit_margin);
  const reorder = Number(p.reorder_level);
  if (!Number.isFinite(quantity) || quantity < 0) {
    return res.status(400).json({ error: "Quantity in stock must be zero or greater." });
  }
  if (!Number.isFinite(buying) || buying < 0 || !Number.isFinite(selling) || selling < 0) {
    return res.status(400).json({ error: "Buying and selling price must be valid non-negative numbers." });
  }
  if (!Number.isFinite(reorder) || reorder < 0) {
    return res.status(400).json({ error: "Reorder level must be zero or greater." });
  }
  if (!Number.isFinite(margin) || margin < 0) {
    return res.status(400).json({ error: "Profit margin must be zero or greater." });
  }
  const existing = await get(
    "SELECT quantity_in_stock, COALESCE(accumulated_stock, 0) AS accumulated_stock FROM medicaments_inventory WHERE id = ?",
    [id]
  );
  if (!existing) return res.status(404).json({ error: "Inventory record not found." });
  const nextQty = Math.floor(quantity);
  const nextAccumulated = nextQty;
  const result = await run(
    `UPDATE medicaments_inventory SET
      date = ?, item_name = ?, quantity_in_stock = ?, accumulated_stock = ?, buying_price = ?, selling_price = ?, profit_margin = ?, reorder_level = ?, updated_at = ?
     WHERE id = ?`,
    [
      dateCanon,
      item,
      nextQty,
      nextAccumulated,
      buying,
      selling,
      margin,
      Math.floor(reorder),
      new Date().toISOString(),
      id,
    ]
  );
  if (result.changes === 0) return res.status(404).json({ error: "Inventory record not found." });
  res.json({ ok: true });
});

app.delete("/api/medicaments/:id", auth, allowRoles("owner"), async (req, res) => {
  const result = await run("DELETE FROM medicaments_inventory WHERE id = ?", [Number(req.params.id)]);
  if (result.changes === 0) return res.status(404).json({ error: "Inventory record not found." });
  res.json({ ok: true });
});

function normalizeGasSizeKg(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 1000) / 1000;
}

async function getGasRowsForSize(sizeKg) {
  const sk = normalizeGasSizeKg(sizeKg);
  if (sk == null) return [];
  return await all("SELECT * FROM gas_inventory WHERE size_kg = ? ORDER BY id ASC", [sk]);
}

async function getGasCurrentLine(sizeKg) {
  const sk = normalizeGasSizeKg(sizeKg);
  if (sk == null) return null;
  const rows = await all("SELECT * FROM gas_inventory WHERE size_kg = ? ORDER BY id DESC", [sk]);
  return rows.length ? rows[0] : null;
}

async function adjustGasStock(sizeKg, deltaQty, recordProfit = true) {
  const rows = await getGasRowsForSize(sizeKg);
  if (!rows.length) throw new Error("No stock record found for this cylinder size.");
  const delta = Number(deltaQty);
  if (!Number.isFinite(delta)) throw new Error("Invalid quantity.");
  const nowIso = new Date().toISOString();
  if (delta >= 0) {
    const target = rows[rows.length - 1];
    const nextQty = Number(target.quantity_in_stock || 0) + delta;
    const margin = Number(target.profit_margin || 0);
    const profitDelta = recordProfit ? -delta * margin : 0;
    const nextAccumulatedProfit = Number(target.accumulated_profit || 0) + profitDelta;
    await run("UPDATE gas_inventory SET quantity_in_stock = ?, accumulated_profit = ?, updated_at = ? WHERE id = ?", [
      nextQty,
      nextAccumulatedProfit,
      nowIso,
      target.id,
    ]);
    return;
  }
  let remaining = -delta;
  const available = rows.reduce((s, r) => s + Number(r.quantity_in_stock || 0), 0);
  if (available < remaining) throw new Error("Not enough stock for this sale.");
  for (const row of rows) {
    if (remaining <= 0) break;
    const q = Number(row.quantity_in_stock || 0);
    if (q <= 0) continue;
    const take = Math.min(q, remaining);
    const margin = Number(row.profit_margin || 0);
    const profitDelta = recordProfit ? take * margin : 0;
    const nextAccumulatedProfit = Number(row.accumulated_profit || 0) + profitDelta;
    await run("UPDATE gas_inventory SET quantity_in_stock = ?, accumulated_profit = ?, updated_at = ? WHERE id = ?", [
      q - take,
      nextAccumulatedProfit,
      nowIso,
      row.id,
    ]);
    remaining -= take;
  }
}

app.get("/api/gas", auth, allowRoles("owner", "employee"), async (_req, res) => {
  const rows = await all("SELECT * FROM gas_inventory ORDER BY id DESC");
  res.json(rows);
});

app.get("/api/gas/employee-items", auth, allowRoles("employee"), async (_req, res) => {
  const rows = await all(
    `SELECT size_kg, COALESCE(SUM(quantity_in_stock), 0) AS quantity_in_stock
     FROM gas_inventory
     GROUP BY size_kg
     HAVING COALESCE(SUM(quantity_in_stock), 0) > 0
     ORDER BY size_kg ASC`
  );
  res.json(rows);
});

app.get("/api/gas/sales", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (req.user.role === "owner") {
    const rows = await all("SELECT * FROM gas_sales ORDER BY id DESC");
    return res.json(rows);
  }
  const rows = await all("SELECT * FROM gas_sales WHERE created_by = ? ORDER BY id DESC", [req.user.username]);
  return res.json(rows);
});

app.post("/api/gas/sales", auth, allowRoles("employee"), async (req, res) => {
  const p = req.body;
  const throughParty = normalizeThroughParty(p.through_party);
  const isThrough = throughParty != null;
  const passThroughStatus = isThrough ? normalizePassThroughStatus(p.pass_through_status) : null;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  if (!employeeSaleDateAllowed(req, res, p.date)) return;
  const sizeKg = normalizeGasSizeKg(p.size_kg);
  if (sizeKg == null) return res.status(400).json({ error: "Cylinder size (kg) must be a positive number." });
  const qty = Math.floor(Number(p.quantity_sold));
  if (!Number.isFinite(qty) || qty < 1) return res.status(400).json({ error: "Quantity sold must be at least 1." });
  const invLine = await getGasCurrentLine(sizeKg);
  if (!invLine) return res.status(400).json({ error: "No inventory record found for this cylinder size." });
  const selling = Number(invLine.selling_price);
  const buying = Number(invLine.buying_price);
  if (!Number.isFinite(selling) || selling < 0 || !Number.isFinite(buying) || buying < 0) {
    return res.status(400).json({ error: "Prices are not set for this size." });
  }
  const price = isThrough ? buying : selling;
  try {
    await adjustGasStock(sizeKg, -qty, !isThrough);
  } catch (err) {
    return res.status(400).json({ error: err.message || "Could not process sale." });
  }
  const nowIso = new Date().toISOString();
  await run(
    `INSERT INTO gas_sales
    (date, size_kg, quantity_sold, price_per_item, total_amount, through_party, pass_through_status, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [dateCanon, sizeKg, qty, price, qty * price, throughParty, passThroughStatus, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true });
});

app.put("/api/gas/sales/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const id = Number(req.params.id);
  const current =
    req.user.role === "employee"
      ? await get("SELECT * FROM gas_sales WHERE id = ? AND created_by = ?", [id, req.user.username])
      : await get("SELECT * FROM gas_sales WHERE id = ?", [id]);
  if (!current) return res.status(404).json({ error: "Sale not found." });
  const p = req.body;
  const throughParty = normalizeThroughParty(p.through_party);
  const isThrough = throughParty != null;
  const passThroughStatus = isThrough
    ? normalizePassThroughStatus(p.pass_through_status ?? current.pass_through_status)
    : null;
  const wasThrough = normalizeThroughParty(current.through_party) != null;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  // Allow editing historical records without blocking by current shop day.
  const sizeKg = normalizeGasSizeKg(p.size_kg);
  if (sizeKg == null) return res.status(400).json({ error: "Cylinder size (kg) must be a positive number." });
  const qty = Math.floor(Number(p.quantity_sold));
  if (!Number.isFinite(qty) || qty < 1) return res.status(400).json({ error: "Quantity sold must be at least 1." });
  const invLine = await getGasCurrentLine(sizeKg);
  if (!invLine) return res.status(400).json({ error: "No inventory record found for this cylinder size." });
  const selling = Number(invLine.selling_price);
  const buying = Number(invLine.buying_price);
  if (!Number.isFinite(selling) || selling < 0 || !Number.isFinite(buying) || buying < 0) {
    return res.status(400).json({ error: "Prices are not set for this size." });
  }
  const price = isThrough ? buying : selling;
  try {
    await run("BEGIN TRANSACTION");
    await adjustGasStock(Number(current.size_kg), Number(current.quantity_sold), !wasThrough);
    await adjustGasStock(sizeKg, -qty, !isThrough);
    await run(
      `UPDATE gas_sales
       SET date = ?, size_kg = ?, quantity_sold = ?, price_per_item = ?, total_amount = ?, through_party = ?, pass_through_status = ?, updated_at = ?
       WHERE id = ?`,
      [dateCanon, sizeKg, qty, price, qty * price, throughParty, passThroughStatus, new Date().toISOString(), id]
    );
    await run("COMMIT");
  } catch (err) {
    try {
      await run("ROLLBACK");
    } catch (_e) {
      // ignore
    }
    return res.status(400).json({ error: err.message || "Could not update sale." });
  }
  res.json({ ok: true });
});

app.delete("/api/gas/sales/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const id = Number(req.params.id);
  const current =
    req.user.role === "employee"
      ? await get("SELECT * FROM gas_sales WHERE id = ? AND created_by = ?", [id, req.user.username])
      : await get("SELECT * FROM gas_sales WHERE id = ?", [id]);
  if (!current) return res.status(404).json({ error: "Sale not found." });
  try {
    const wasThrough = normalizeThroughParty(current.through_party) != null;
    await adjustGasStock(Number(current.size_kg), Number(current.quantity_sold), !wasThrough);
  } catch (err) {
    return res.status(400).json({ error: err.message || "Could not delete sale." });
  }
  await run("DELETE FROM gas_sales WHERE id = ?", [id]);
  res.json({ ok: true });
});

app.put("/api/gas/sales/:id/pass-through-status", auth, allowRoles("owner"), async (req, res) => {
  const id = Number(req.params.id);
  const row = await get("SELECT * FROM gas_sales WHERE id = ?", [id]);
  if (!row) return res.status(404).json({ error: "Sale not found." });
  if (normalizeThroughParty(row.through_party) == null) {
    return res.status(400).json({ error: "Only pass-through sales have status." });
  }
  const status = normalizePassThroughStatus(req.body?.status);
  await run("UPDATE gas_sales SET pass_through_status = ?, updated_at = ? WHERE id = ?", [
    status,
    new Date().toISOString(),
    id,
  ]);
  res.json({ ok: true });
});

app.post("/api/gas", auth, allowRoles("owner"), async (req, res) => {
  const p = req.body;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const sizeKg = normalizeGasSizeKg(p.size_kg);
  if (sizeKg == null) return res.status(400).json({ error: "Cylinder size (kg) must be a positive number." });
  const quantity = Number(p.quantity_in_stock);
  const buying = Number(p.buying_price);
  const selling = Number(p.selling_price);
  const margin = Number(p.profit_margin);
  const reorder = Number(p.reorder_level);
  if (!Number.isFinite(quantity) || quantity < 0) {
    return res.status(400).json({ error: "Quantity in stock must be zero or greater." });
  }
  if (!Number.isFinite(buying) || buying < 0 || !Number.isFinite(selling) || selling < 0) {
    return res.status(400).json({ error: "Buying and selling price must be valid non-negative numbers." });
  }
  if (!Number.isFinite(reorder) || reorder < 0) {
    return res.status(400).json({ error: "Reorder level must be zero or greater." });
  }
  if (!Number.isFinite(margin) || margin < 0) {
    return res.status(400).json({ error: "Profit margin must be zero or greater." });
  }
  const qtyAdd = Math.floor(quantity);
  const existing = await get("SELECT * FROM gas_inventory WHERE size_kg = ? ORDER BY id DESC LIMIT 1", [sizeKg]);
  if (existing) {
    await run(
      `UPDATE gas_inventory SET
       date = ?, quantity_in_stock = ?, accumulated_stock = ?, buying_price = ?, selling_price = ?, profit_margin = ?, reorder_level = ?, updated_at = ?
       WHERE id = ?`,
      [
        dateCanon,
        Number(existing.quantity_in_stock || 0) + qtyAdd,
        Number(existing.accumulated_stock || 0) + qtyAdd,
        buying,
        selling,
        margin,
        Math.floor(reorder),
        new Date().toISOString(),
        existing.id,
      ]
    );
  } else {
    await run(
      `INSERT INTO gas_inventory
      (date, size_kg, quantity_in_stock, accumulated_stock, buying_price, selling_price, profit_margin, accumulated_profit, reorder_level, created_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [
        dateCanon,
        sizeKg,
        qtyAdd,
        qtyAdd,
        buying,
        selling,
        margin,
        Math.floor(reorder),
        req.user.username,
        new Date().toISOString(),
      ]
    );
  }
  res.json({ ok: true });
});

app.put("/api/gas/:id", auth, allowRoles("owner"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id < 1) return res.status(400).json({ error: "Invalid inventory id." });
  const p = req.body;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const sizeKg = normalizeGasSizeKg(p.size_kg);
  if (sizeKg == null) return res.status(400).json({ error: "Cylinder size (kg) must be a positive number." });
  const quantity = Number(p.quantity_in_stock);
  const buying = Number(p.buying_price);
  const selling = Number(p.selling_price);
  const margin = Number(p.profit_margin);
  const reorder = Number(p.reorder_level);
  if (!Number.isFinite(quantity) || quantity < 0) {
    return res.status(400).json({ error: "Quantity in stock must be zero or greater." });
  }
  if (!Number.isFinite(buying) || buying < 0 || !Number.isFinite(selling) || selling < 0) {
    return res.status(400).json({ error: "Buying and selling price must be valid non-negative numbers." });
  }
  if (!Number.isFinite(reorder) || reorder < 0) {
    return res.status(400).json({ error: "Reorder level must be zero or greater." });
  }
  if (!Number.isFinite(margin) || margin < 0) {
    return res.status(400).json({ error: "Profit margin must be zero or greater." });
  }
  const existing = await get(
    "SELECT quantity_in_stock, COALESCE(accumulated_stock, 0) AS accumulated_stock, size_kg FROM gas_inventory WHERE id = ?",
    [id]
  );
  if (!existing) return res.status(404).json({ error: "Inventory record not found." });
  if (Number(existing.size_kg) !== sizeKg) {
    return res.status(400).json({ error: "Cylinder size (kg) cannot be changed on an existing row. Add stock under that size instead." });
  }
  const nextQty = Math.floor(quantity);
  const oldQty = Number(existing.quantity_in_stock || 0);
  const addOnly = Math.max(0, nextQty - oldQty);
  const nextAccumulated = Number(existing.accumulated_stock || 0) + addOnly;
  const result = await run(
    `UPDATE gas_inventory SET
      date = ?, size_kg = ?, quantity_in_stock = ?, accumulated_stock = ?, buying_price = ?, selling_price = ?, profit_margin = ?, reorder_level = ?, updated_at = ?
     WHERE id = ?`,
    [
      dateCanon,
      sizeKg,
      nextQty,
      nextAccumulated,
      buying,
      selling,
      margin,
      Math.floor(reorder),
      new Date().toISOString(),
      id,
    ]
  );
  if (result.changes === 0) return res.status(404).json({ error: "Inventory record not found." });
  res.json({ ok: true });
});

app.delete("/api/gas/:id", auth, allowRoles("owner"), async (req, res) => {
  const result = await run("DELETE FROM gas_inventory WHERE id = ?", [Number(req.params.id)]);
  if (result.changes === 0) return res.status(404).json({ error: "Inventory record not found." });
  res.json({ ok: true });
});

app.get("/api/expenditure", auth, allowRoles("owner", "employee"), async (_req, res) => {
  const rows = await all("SELECT * FROM employee_expenditure ORDER BY date DESC, id DESC");
  res.json(rows);
});

function normalizeExpenditureCategory(val) {
  const s = String(val || "").trim().toLowerCase();
  if (s === "operational costs" || s === "operational" || s === "ops") return "Operational costs";
  return "Other";
}

const BALANCE_DAILY_OPS_AMANA = 540;
const BALANCE_DAILY_OPS_UFARAY = 180;

function balanceDailyOperationalCostKesServer() {
  return activeTenant() === "ufaray" ? BALANCE_DAILY_OPS_UFARAY : BALANCE_DAILY_OPS_AMANA;
}

function monthKeyFromDMY(dmy) {
  const parts = parseSaleDateDMY(dmy);
  if (!parts) return null;
  return `${parts.y}-${String(parts.m).padStart(2, "0")}`;
}

function monthShortLabelFromKey(monthKey) {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey || "");
  if (!m) return monthKey || "";
  const mo = Number(m[2]);
  const names = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  return names[mo - 1] || monthKey;
}

/** Inclusive operational days: 1st of the calendar month through today (shop day). */
function calendarMonthOperationalDays(dmy) {
  const parts = parseSaleDateDMY(dmy);
  if (!parts) return 0;
  return parts.d;
}

function calendarMonthCycleLabel(dmy) {
  const parts = parseSaleDateDMY(dmy);
  if (!parts) return "";
  const monthName = monthShortLabelFromKey(`${parts.y}-${String(parts.m).padStart(2, "0")}`);
  const lastDay = new Date(Date.UTC(parts.y, parts.m, 0)).getUTCDate();
  return `${monthName} (day ${parts.d} of ${lastDay})`;
}

function monthlyRecordsTenantAllowed() {
  return activeTenant() === "amana" || activeTenant() === "ufaray";
}

async function performBusinessMonthReset() {
  await run("UPDATE inventory SET accumulated_profit = 0");
  await run("UPDATE retail_feed_pricing SET accumulated_profit = 0");
  await run("UPDATE chicken_breeds SET accumulated_profit = 0");
  await run("UPDATE feeders_drinkers_inventory SET accumulated_profit = 0");
  await run("UPDATE medicaments_inventory SET accumulated_profit = 0");
  await run("UPDATE gas_inventory SET accumulated_profit = 0");
}

/** When the calendar month changes, save the prior month (if needed) and reset accumulated profits. */
async function ensureCurrentBusinessMonth() {
  if (!monthlyRecordsTenantAllowed()) return;

  const today = todayDMY();
  const currentKey = monthKeyFromDMY(today);
  if (!currentKey) return;

  const row = await get("SELECT value FROM app_meta WHERE key = ?", ["business_month_key"]);
  const storedKey = String(row?.value || "").trim() || null;

  if (!storedKey) {
    await run(`INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)`, [
      "business_month_key",
      currentKey,
    ]);
    return;
  }

  if (storedKey === currentKey) return;

  await run("BEGIN TRANSACTION");
  try {
    const dup = await get("SELECT id FROM monthly_records WHERE month_key = ?", [storedKey]);
    if (!dup) {
      const snap = await computeMonthlyRecordsSnapshot(storedKey);
      const nowIso = new Date().toISOString();
      await run(
        `INSERT INTO monthly_records (month_key, month_label, combined_profit, expenditure, balance, closed_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          storedKey,
          monthShortLabelFromKey(storedKey),
          snap.combinedProfit,
          snap.expenditure,
          snap.rawBalance,
          nowIso,
          "system",
        ]
      );
    }
    await performBusinessMonthReset();
    await rebuildFeedersDrinkersAccumulatedProfitForMonth(currentKey);
    await run(`INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)`, [
      "business_month_key",
      currentKey,
    ]);
    await run("COMMIT");
  } catch (err) {
    await run("ROLLBACK").catch(() => {});
    throw err;
  }
}

function parseMonthKeyParts(monthKey) {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey || "");
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]) };
}

/** Operational days for balance: current month uses day-of-month; closed months use full month length. */
function calendarMonthOperationalDaysForMonthKey(monthKey, todayDmy) {
  const todayKey = monthKeyFromDMY(todayDmy);
  const parts = parseMonthKeyParts(monthKey);
  if (!parts) return 0;
  if (monthKey === todayKey) return calendarMonthOperationalDays(todayDmy);
  if (monthKey < todayKey) return new Date(Date.UTC(parts.y, parts.m, 0)).getUTCDate();
  return 0;
}

function calendarMonthCycleLabelForMonthKey(monthKey, todayDmy) {
  const parts = parseMonthKeyParts(monthKey);
  if (!parts) return "";
  const monthName = monthShortLabelFromKey(monthKey);
  const lastDay = new Date(Date.UTC(parts.y, parts.m, 0)).getUTCDate();
  const todayKey = monthKeyFromDMY(todayDmy);
  if (monthKey === todayKey) {
    const todayParts = parseSaleDateDMY(todayDmy);
    const dayNum = todayParts?.d || 0;
    return `${monthName} (day ${dayNum} of ${lastDay})`;
  }
  return `${monthName} (${lastDay} days)`;
}

async function computeCombinedAccumulatedProfitTotal(monthKey = null) {
  const mk = monthKey || monthKeyFromDMY(todayDMY());
  const feed = Number((await computeCumulativeFeedBagSalesProfit(mk)).totalProfit) || 0;
  const retail = Number((await computeCumulativeRetailKgProfit()).totalProfit) || 0;
  const chicken = Number((await computeChickenProfitSummary(null, mk)).cumulativeProfit) || 0;
  const fdRow = await get("SELECT COALESCE(SUM(accumulated_profit), 0) AS t FROM feeders_drinkers_inventory");
  const medRow = await get("SELECT COALESCE(SUM(accumulated_profit), 0) AS t FROM medicaments_inventory");
  const gasRow = await get("SELECT COALESCE(SUM(accumulated_profit), 0) AS t FROM gas_inventory");
  return (
    feed +
    retail +
    chicken +
    (Number(fdRow?.t) || 0) +
    (Number(medRow?.t) || 0) +
    (Number(gasRow?.t) || 0)
  );
}

async function computeTotalExpenditureMoneyOut(monthKey = null) {
  const mk = monthKey || monthKeyFromDMY(todayDMY());
  const rows = await all("SELECT money_out, date FROM employee_expenditure");
  let total = 0;
  for (const r of rows) {
    if (mk) {
      const rowMonth = monthKeyFromDMY(normalizeInventoryDate(r.date) || r.date);
      if (rowMonth !== mk) continue;
    }
    total += Number(r.money_out) || 0;
  }
  return total;
}

async function computeOwnerBalanceRemaining(monthKey = null) {
  const mk = monthKey || monthKeyFromDMY(todayDMY());
  const combined = await computeCombinedAccumulatedProfitTotal(mk);
  const totalExpenditure = await computeTotalExpenditureMoneyOut(mk);
  const today = todayDMY();
  const dailyOps = balanceDailyOperationalCostKesServer();
  const daysInMonth = calendarMonthOperationalDaysForMonthKey(mk, today);
  const operational = daysInMonth * dailyOps;
  return combined - operational - totalExpenditure;
}

async function sumLoanRepaymentsForMonth(monthKey) {
  const row = await get(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM loan_repayments WHERE month_key = ?`,
    [String(monthKey || "").trim()]
  );
  return Number(row?.total) || 0;
}

async function computeEffectiveOwnerBalance(monthKey = null) {
  const mk = monthKey || monthKeyFromDMY(todayDMY());
  const raw = await computeOwnerBalanceRemaining(mk);
  const loans = await sumLoanRepaymentsForMonth(mk);
  return roundMoney(raw + loans);
}

async function computeMonthlyRecordsSnapshot(forMonthKey = null) {
  const monthKey = forMonthKey || monthKeyFromDMY(todayDMY());
  const rawBalance = roundMoney(await computeOwnerBalanceRemaining(monthKey));
  const loanRepayment = roundMoney(await sumLoanRepaymentsForMonth(monthKey));
  return {
    combinedProfit: roundMoney(await computeCombinedAccumulatedProfitTotal(monthKey)),
    expenditure: roundMoney(await computeTotalExpenditureMoneyOut(monthKey)),
    loanRepayment,
    rawBalance,
    balance: roundMoney(rawBalance + loanRepayment),
  };
}

app.post("/api/expenditure", auth, allowRoles("owner", "employee"), async (req, res) => {
  const p = req.body;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  if (!description) return res.status(400).json({ error: "Description is required." });
  const moneyOut = Number(p.money_out);
  if (!Number.isFinite(moneyOut) || moneyOut < 0) {
    return res.status(400).json({ error: "Money out must be a valid non-negative number." });
  }
  const category = normalizeExpenditureCategory(p.category);
  const total = moneyOut;
  const nowIso = new Date().toISOString();
  await run(
    `INSERT INTO employee_expenditure (date, description, money_out, total, category, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [dateCanon, description, moneyOut, total, category, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true });
});

app.put("/api/expenditure/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const id = Number(req.params.id);
  const existing =
    req.user.role === "owner"
      ? await get("SELECT * FROM employee_expenditure WHERE id = ?", [id])
      : await get("SELECT * FROM employee_expenditure WHERE id = ? AND created_by = ?", [id, req.user.username]);
  if (!existing) return res.status(404).json({ error: "Record not found." });
  const p = req.body;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  // Allow editing historical records without blocking by current shop day.
  const description = String(p.description || "").trim();
  if (!description) return res.status(400).json({ error: "Description is required." });
  const moneyOut = Number(p.money_out);
  if (!Number.isFinite(moneyOut) || moneyOut < 0) {
    return res.status(400).json({ error: "Money out must be a valid non-negative number." });
  }
  const category = normalizeExpenditureCategory(p.category);
  const total = moneyOut;
  await run(
    `UPDATE employee_expenditure SET date = ?, description = ?, money_out = ?, total = ?, category = ?, updated_at = ? WHERE id = ?`,
    [dateCanon, description, moneyOut, total, category, new Date().toISOString(), id]
  );
  res.json({ ok: true });
});

app.delete("/api/expenditure/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const result =
    req.user.role === "owner"
      ? await run("DELETE FROM employee_expenditure WHERE id = ?", [Number(req.params.id)])
      : await run("DELETE FROM employee_expenditure WHERE id = ? AND created_by = ?", [
          Number(req.params.id),
          req.user.username,
        ]);
  if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
  res.json({ ok: true });
});

app.get("/api/inventory-lots", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!inventoryLotsTenantEnabled()) return res.json([]);
  await ensureInventoryLotsSeeded();
  const rows = await all("SELECT * FROM inventory_lots ORDER BY id ASC");
  res.json(rows);
});

app.post("/api/inventory-lots", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!inventoryLotsTenantEnabled()) {
    return res.status(403).json({ error: "Lots are not available for this workspace." });
  }
  const name = String(req.body?.name || "").trim();
  if (!name) return res.status(400).json({ error: "Lot name is required." });
  const nowIso = new Date().toISOString();
  const result = await run(
    "INSERT INTO inventory_lots (name, created_by, created_at, updated_at) VALUES (?, ?, ?, ?)",
    [name, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true, id: result.lastID, name });
});

app.get("/api/rose/inventory", auth, allowRoles("owner", "employee"), async (req, res) => {
  const lotId = await resolveLotIdForRequest(req);
  if (lotId == null) return res.status(400).json({ error: "lot_id is required." });
  const rows =
    req.user.role === "owner"
      ? await all("SELECT * FROM rose_inventory_entries WHERE lot_id = ? ORDER BY id DESC", [lotId])
      : await all("SELECT * FROM rose_inventory_entries WHERE lot_id = ? AND created_by = ? ORDER BY id DESC", [
          lotId,
          req.user.username,
        ]);
  res.json(rows);
});

function parseRoseNonNegativeField(raw, label) {
  if (raw == null || String(raw).trim() === "") return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`${label} must be zero or greater.`);
  }
  return n;
}

function normalizeRoseSaleVia(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "terry") return "Terry";
  if (s === "cess") return "Cess";
  if (s === "shop") return "Shop";
  return null;
}

app.post("/api/rose/inventory", auth, allowRoles("owner", "employee"), async (req, res) => {
  const lotId = await resolveLotIdForRequest(req);
  if (lotId == null) return res.status(400).json({ error: "lot_id is required." });
  const p = req.body;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  let quantity = 0;
  let unitPrice = 0;
  let moneyIn = 0;
  let moneyOut = 0;
  let mortality = 0;
  const saleVia = normalizeRoseSaleVia(p.sale_via);
  if (!saleVia) return res.status(400).json({ error: "Sale via must be Terry, Cess, or Shop." });
  try {
    quantity = parseRoseNonNegativeField(p.quantity, "Quantity");
    unitPrice = parseRoseNonNegativeField(p.unit_price, "Unit price");
    moneyIn = parseRoseNonNegativeField(p.money_in, "Money in");
    moneyOut = parseRoseNonNegativeField(p.money_out, "Money out");
    mortality = parseRoseNonNegativeField(p.mortality, "Mortality");
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  const nowIso = new Date().toISOString();
  await run(
    `INSERT INTO rose_inventory_entries (date, description, quantity, unit_price, money_in, money_out, mortality, sale_via, lot_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [dateCanon, description, quantity, unitPrice, moneyIn, moneyOut, mortality, saleVia, lotId, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true });
});

app.put("/api/rose/inventory/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const id = Number(req.params.id);
  const existing =
    req.user.role === "owner"
      ? await get("SELECT * FROM rose_inventory_entries WHERE id = ?", [id])
      : await get("SELECT * FROM rose_inventory_entries WHERE id = ? AND created_by = ?", [id, req.user.username]);
  if (!existing) return res.status(404).json({ error: "Record not found." });
  const p = req.body;
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  let quantity = 0;
  let unitPrice = 0;
  let moneyIn = 0;
  let moneyOut = 0;
  let mortality = 0;
  const saleVia = normalizeRoseSaleVia(p.sale_via);
  if (!saleVia) return res.status(400).json({ error: "Sale via must be Terry, Cess, or Shop." });
  try {
    quantity = parseRoseNonNegativeField(p.quantity, "Quantity");
    unitPrice = parseRoseNonNegativeField(p.unit_price, "Unit price");
    moneyIn = parseRoseNonNegativeField(p.money_in, "Money in");
    moneyOut = parseRoseNonNegativeField(p.money_out, "Money out");
    mortality = parseRoseNonNegativeField(p.mortality, "Mortality");
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  await run(
    `UPDATE rose_inventory_entries
     SET date = ?, description = ?, quantity = ?, unit_price = ?, money_in = ?, money_out = ?, mortality = ?, sale_via = ?, updated_at = ?
     WHERE id = ?`,
    [dateCanon, description, quantity, unitPrice, moneyIn, moneyOut, mortality, saleVia, new Date().toISOString(), id]
  );
  res.json({ ok: true });
});

app.delete("/api/rose/inventory/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const result =
    req.user.role === "owner"
      ? await run("DELETE FROM rose_inventory_entries WHERE id = ?", [Number(req.params.id)])
      : await run("DELETE FROM rose_inventory_entries WHERE id = ? AND created_by = ?", [Number(req.params.id), req.user.username]);
  if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
  res.json({ ok: true });
});

app.get("/api/nahashon-accounts", auth, allowRoles("owner", "employee"), async (req, res) => {
  const lotId = await resolveLotIdForRequest(req);
  if (lotId == null) return res.status(400).json({ error: "lot_id is required." });
  const rows =
    req.user.role === "owner"
      ? await all("SELECT * FROM nahashon_accounts_entries WHERE lot_id = ? ORDER BY id DESC", [lotId])
      : await all("SELECT * FROM nahashon_accounts_entries WHERE lot_id = ? AND created_by = ? ORDER BY id DESC", [
          lotId,
          req.user.username,
        ]);
  res.json(rows);
});

app.post("/api/nahashon-accounts", auth, allowRoles("owner", "employee"), async (req, res) => {
  const lotId = await resolveLotIdForRequest(req);
  if (lotId == null) return res.status(400).json({ error: "lot_id is required." });
  const p = req.body || {};
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  const saleVia = normalizeRoseSaleVia(p.sale_via);
  if (!saleVia) return res.status(400).json({ error: "Sale via must be Terry, Cess, or Shop." });
  let quantity, unitPrice, moneyIn, moneyOut, mortality;
  try {
    quantity = parseRoseNonNegativeField(p.quantity, "Quantity");
    unitPrice = parseRoseNonNegativeField(p.unit_price, "Unit price");
    moneyIn = parseRoseNonNegativeField(p.money_in, "Money in");
    moneyOut = parseRoseNonNegativeField(p.money_out, "Money out");
    mortality = parseRoseNonNegativeField(p.mortality, "Mortality");
  } catch (error) {
    return res.status(400).json({ error: error.message || "Invalid values." });
  }
  const nowIso = new Date().toISOString();
  await run(
    `INSERT INTO nahashon_accounts_entries (date, description, quantity, unit_price, money_in, money_out, mortality, sale_via, lot_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [dateCanon, description, quantity, unitPrice, moneyIn, moneyOut, mortality, saleVia, lotId, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true });
});

app.put("/api/nahashon-accounts/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const id = Number(req.params.id);
  const existing =
    req.user.role === "owner"
      ? await get("SELECT * FROM nahashon_accounts_entries WHERE id = ?", [id])
      : await get("SELECT * FROM nahashon_accounts_entries WHERE id = ? AND created_by = ?", [id, req.user.username]);
  if (!existing) return res.status(404).json({ error: "Record not found." });
  const p = req.body || {};
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  const saleVia = normalizeRoseSaleVia(p.sale_via);
  if (!saleVia) return res.status(400).json({ error: "Sale via must be Terry, Cess, or Shop." });
  let quantity, unitPrice, moneyIn, moneyOut, mortality;
  try {
    quantity = parseRoseNonNegativeField(p.quantity, "Quantity");
    unitPrice = parseRoseNonNegativeField(p.unit_price, "Unit price");
    moneyIn = parseRoseNonNegativeField(p.money_in, "Money in");
    moneyOut = parseRoseNonNegativeField(p.money_out, "Money out");
    mortality = parseRoseNonNegativeField(p.mortality, "Mortality");
  } catch (error) {
    return res.status(400).json({ error: error.message || "Invalid values." });
  }
  await run(
    `UPDATE nahashon_accounts_entries
     SET date = ?, description = ?, quantity = ?, unit_price = ?, money_in = ?, money_out = ?, mortality = ?, sale_via = ?, updated_at = ?
     WHERE id = ?`,
    [dateCanon, description, quantity, unitPrice, moneyIn, moneyOut, mortality, saleVia, new Date().toISOString(), id]
  );
  res.json({ ok: true });
});

app.get("/api/faith-expenses", auth, allowRoles("owner", "employee"), async (req, res) => {
  const lotId = await resolveLotIdForRequest(req);
  if (lotId == null) return res.status(400).json({ error: "lot_id is required." });
  const rows =
    req.user.role === "owner"
      ? await all("SELECT * FROM faith_expenses_entries WHERE lot_id = ? ORDER BY id DESC", [lotId])
      : await all("SELECT * FROM faith_expenses_entries WHERE lot_id = ? AND created_by = ? ORDER BY id DESC", [
          lotId,
          req.user.username,
        ]);
  res.json(rows);
});

app.post("/api/faith-expenses", auth, allowRoles("owner", "employee"), async (req, res) => {
  const lotId = await resolveLotIdForRequest(req);
  if (lotId == null) return res.status(400).json({ error: "lot_id is required." });
  const p = req.body || {};
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  if (!description) return res.status(400).json({ error: "Description is required." });
  let moneyOut;
  try {
    moneyOut = parseRoseNonNegativeField(p.money_out, "Money out");
  } catch (error) {
    return res.status(400).json({ error: error.message || "Invalid money out." });
  }
  const nowIso = new Date().toISOString();
  await run(
    `INSERT INTO faith_expenses_entries (date, description, money_out, lot_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [dateCanon, description, moneyOut, lotId, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true });
});

app.put("/api/faith-expenses/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const id = Number(req.params.id);
  const existing =
    req.user.role === "owner"
      ? await get("SELECT * FROM faith_expenses_entries WHERE id = ?", [id])
      : await get("SELECT * FROM faith_expenses_entries WHERE id = ? AND created_by = ?", [id, req.user.username]);
  if (!existing) return res.status(404).json({ error: "Record not found." });
  const p = req.body || {};
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  if (!description) return res.status(400).json({ error: "Description is required." });
  let moneyOut;
  try {
    moneyOut = parseRoseNonNegativeField(p.money_out, "Money out");
  } catch (error) {
    return res.status(400).json({ error: error.message || "Invalid money out." });
  }
  await run(
    `UPDATE faith_expenses_entries SET date = ?, description = ?, money_out = ?, updated_at = ? WHERE id = ?`,
    [dateCanon, description, moneyOut, new Date().toISOString(), id]
  );
  res.json({ ok: true });
});

app.delete("/api/faith-expenses/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const result =
    req.user.role === "owner"
      ? await run("DELETE FROM faith_expenses_entries WHERE id = ?", [Number(req.params.id)])
      : await run("DELETE FROM faith_expenses_entries WHERE id = ? AND created_by = ?", [
          Number(req.params.id),
          req.user.username,
        ]);
  if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
  res.json({ ok: true });
});

const FAITH_SALES_DEFAULT_PRICE_PER_CHICKEN = 450;

function parseFaithSalesBody(p) {
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) {
    const err = new Error("Invalid date. Use DD/MM/YYYY.");
    err.status = 400;
    throw err;
  }
  const description = String(p.description || "").trim();
  let numChickens;
  let pricePerChicken;
  let amountPaid;
  try {
    numChickens = parseRoseNonNegativeField(p.num_chickens, "Number of chickens");
    const rawPrice = p.price_per_chicken;
    if (rawPrice === undefined || rawPrice === null || String(rawPrice).trim() === "") {
      pricePerChicken = FAITH_SALES_DEFAULT_PRICE_PER_CHICKEN;
    } else {
      pricePerChicken = parseRoseNonNegativeField(rawPrice, "Price per chicken");
    }
    amountPaid = parseRoseNonNegativeField(p.amount_paid, "Amount paid");
  } catch (error) {
    const err = new Error(error.message || "Invalid values.");
    err.status = 400;
    throw err;
  }
  if (numChickens <= 0) {
    const err = new Error("Number of chickens must be greater than zero.");
    err.status = 400;
    throw err;
  }
  const totalAmount = roundMoney(numChickens * pricePerChicken);
  const amountBalance = roundMoney(totalAmount - amountPaid);
  return {
    dateCanon,
    description,
    numChickens,
    pricePerChicken,
    totalAmount,
    amountPaid,
    amountBalance,
  };
}

app.get("/api/faith-sales", auth, allowRoles("owner", "employee"), async (req, res) => {
  const lotId = await resolveLotIdForRequest(req);
  if (lotId == null) return res.status(400).json({ error: "lot_id is required." });
  const rows =
    req.user.role === "owner"
      ? await all("SELECT * FROM faith_sales_entries WHERE lot_id = ? ORDER BY id DESC", [lotId])
      : await all("SELECT * FROM faith_sales_entries WHERE lot_id = ? AND created_by = ? ORDER BY id DESC", [
          lotId,
          req.user.username,
        ]);
  res.json(rows);
});

app.post("/api/faith-sales", auth, allowRoles("owner", "employee"), async (req, res) => {
  const lotId = await resolveLotIdForRequest(req);
  if (lotId == null) return res.status(400).json({ error: "lot_id is required." });
  let parsed;
  try {
    parsed = parseFaithSalesBody(req.body || {});
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message });
  }
  const nowIso = new Date().toISOString();
  await run(
    `INSERT INTO faith_sales_entries
     (date, num_chickens, price_per_chicken, description, total_amount, amount_paid, amount_balance, lot_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      parsed.dateCanon,
      parsed.numChickens,
      parsed.pricePerChicken,
      parsed.description,
      parsed.totalAmount,
      parsed.amountPaid,
      parsed.amountBalance,
      lotId,
      req.user.username,
      nowIso,
      nowIso,
    ]
  );
  res.json({ ok: true });
});

app.put("/api/faith-sales/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const id = Number(req.params.id);
  const existing =
    req.user.role === "owner"
      ? await get("SELECT * FROM faith_sales_entries WHERE id = ?", [id])
      : await get("SELECT * FROM faith_sales_entries WHERE id = ? AND created_by = ?", [id, req.user.username]);
  if (!existing) return res.status(404).json({ error: "Record not found." });
  let parsed;
  try {
    parsed = parseFaithSalesBody(req.body || {});
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message });
  }
  await run(
    `UPDATE faith_sales_entries
     SET date = ?, num_chickens = ?, price_per_chicken = ?, description = ?, total_amount = ?, amount_paid = ?, amount_balance = ?, updated_at = ?
     WHERE id = ?`,
    [
      parsed.dateCanon,
      parsed.numChickens,
      parsed.pricePerChicken,
      parsed.description,
      parsed.totalAmount,
      parsed.amountPaid,
      parsed.amountBalance,
      new Date().toISOString(),
      id,
    ]
  );
  res.json({ ok: true });
});

app.delete("/api/faith-sales/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const result =
    req.user.role === "owner"
      ? await run("DELETE FROM faith_sales_entries WHERE id = ?", [Number(req.params.id)])
      : await run("DELETE FROM faith_sales_entries WHERE id = ? AND created_by = ?", [
          Number(req.params.id),
          req.user.username,
        ]);
  if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
  res.json({ ok: true });
});

app.delete("/api/nahashon-accounts/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const result =
    req.user.role === "owner"
      ? await run("DELETE FROM nahashon_accounts_entries WHERE id = ?", [Number(req.params.id)])
      : await run("DELETE FROM nahashon_accounts_entries WHERE id = ? AND created_by = ?", [Number(req.params.id), req.user.username]);
  if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
  res.json({ ok: true });
});

app.get("/api/cess-accounts", auth, allowRoles("owner", "employee"), async (req, res) => {
  const rows =
    req.user.role === "owner"
      ? await all("SELECT * FROM cess_accounts_entries ORDER BY id DESC")
      : await all("SELECT * FROM cess_accounts_entries WHERE created_by = ? ORDER BY id DESC", [req.user.username]);
  res.json(rows);
});

app.post("/api/cess-accounts", auth, allowRoles("owner", "employee"), async (req, res) => {
  const p = req.body || {};
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  const saleVia = normalizeRoseSaleVia(p.sale_via);
  if (!saleVia) return res.status(400).json({ error: "Sale via must be Terry, Cess, or Shop." });
  let quantity;
  let unitPrice;
  let moneyIn;
  let moneyOut;
  try {
    quantity = parseRoseNonNegativeField(p.quantity, "Quantity");
    unitPrice = parseRoseNonNegativeField(p.unit_price, "Unit price");
    moneyIn = parseRoseNonNegativeField(p.money_in, "Money in");
    moneyOut = parseRoseNonNegativeField(p.money_out, "Money out");
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  const mortality = 0;
  const nowIso = new Date().toISOString();
  await run(
    `INSERT INTO cess_accounts_entries (date, description, quantity, unit_price, money_in, money_out, mortality, sale_via, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [dateCanon, description, quantity, unitPrice, moneyIn, moneyOut, mortality, saleVia, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true });
});

app.put("/api/cess-accounts/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const id = Number(req.params.id);
  const existing =
    req.user.role === "owner"
      ? await get("SELECT * FROM cess_accounts_entries WHERE id = ?", [id])
      : await get("SELECT * FROM cess_accounts_entries WHERE id = ? AND created_by = ?", [id, req.user.username]);
  if (!existing) return res.status(404).json({ error: "Record not found." });
  const p = req.body || {};
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  const saleVia = normalizeRoseSaleVia(p.sale_via);
  if (!saleVia) return res.status(400).json({ error: "Sale via must be Terry, Cess, or Shop." });
  let quantity;
  let unitPrice;
  let moneyIn;
  let moneyOut;
  try {
    quantity = parseRoseNonNegativeField(p.quantity, "Quantity");
    unitPrice = parseRoseNonNegativeField(p.unit_price, "Unit price");
    moneyIn = parseRoseNonNegativeField(p.money_in, "Money in");
    moneyOut = parseRoseNonNegativeField(p.money_out, "Money out");
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  const mortality = 0;
  await run(
    `UPDATE cess_accounts_entries
     SET date = ?, description = ?, quantity = ?, unit_price = ?, money_in = ?, money_out = ?, mortality = ?, sale_via = ?, updated_at = ?
     WHERE id = ?`,
    [dateCanon, description, quantity, unitPrice, moneyIn, moneyOut, mortality, saleVia, new Date().toISOString(), id]
  );
  res.json({ ok: true });
});

app.delete("/api/cess-accounts/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const result =
    req.user.role === "owner"
      ? await run("DELETE FROM cess_accounts_entries WHERE id = ?", [Number(req.params.id)])
      : await run("DELETE FROM cess_accounts_entries WHERE id = ? AND created_by = ?", [Number(req.params.id), req.user.username]);
  if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
  res.json({ ok: true });
});

function parseMeterBillsPeriodDateOptional(value, label) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const canon = normalizeInventoryDate(raw);
  if (!canon) {
    const err = new Error(`Invalid ${label}. Choose a valid billing month.`);
    err.status = 400;
    throw err;
  }
  return canon;
}

function billingMonthSortKeyFromDMY(dmy) {
  const parts = parseSaleDateDMY(dmy);
  if (!parts) return 0;
  return parts.year * 12 + parts.month;
}

function meterBillsEntryUnitLabels() {
  if (activeTenant() === "electricity-bills") {
    return {
      current: "Current meter reading (kWh)",
      previous: "Previous meter reading (kWh)",
      price: "Price per kWh",
      unit: "kWh",
    };
  }
  return {
    current: "Current meter reading (mÂ³)",
    previous: "Previous meter reading (mÂ³)",
    price: "Price per mÂ³",
    unit: "mÂ³",
  };
}

function parseMeterBillsEntryBody(p, options = {}) {
  const unitLabels = meterBillsEntryUnitLabels();
  const dateFrom = parseMeterBillsPeriodDateOptional(p.date_from, "Billing Month From");
  const dateTo = parseMeterBillsPeriodDateOptional(p.date_to, "Billing Month To");
  const dateCanon =
    normalizeInventoryDate(p.date) ||
    normalizeInventoryDate(dateTo) ||
    normalizeInventoryDate(dateFrom) ||
    todayDMY();
  if (dateFrom && dateTo && billingMonthSortKeyFromDMY(dateFrom) > billingMonthSortKeyFromDMY(dateTo)) {
    const err = new Error("Billing Month From must be on or before Billing Month To.");
    err.status = 400;
    throw err;
  }
  const description = String(p.description || "").trim();
  const billTo = String(p.bill_to || "").trim();
  let currentMeter;
  let previousMeter;
  let pricePerM3;
  try {
    currentMeter = parseRoseNonNegativeField(p.current_meter_reading, unitLabels.current);
    previousMeter = parseRoseNonNegativeField(p.previous_meter_reading, unitLabels.previous);
    pricePerM3 = parseRoseNonNegativeField(p.price_per_m3, unitLabels.price);
  } catch (error) {
    const err = new Error(error.message || "Invalid values.");
    err.status = 400;
    throw err;
  }
  if (currentMeter < previousMeter) {
    const err = new Error("Current meter reading must be greater than or equal to previous meter reading.");
    err.status = 400;
    throw err;
  }
  const unitsUsed = roundMoney(currentMeter - previousMeter);
  let directWaterPumping = 0;
  if (options.trackDirectWaterPumping) {
    try {
      directWaterPumping = parseRoseNonNegativeField(p.direct_water_pumping ?? 0, "Direct water pumping");
    } catch (error) {
      const err = new Error(error.message || "Invalid direct water pumping.");
      err.status = 400;
      throw err;
    }
  }
  const currentBilling = roundMoney((unitsUsed + directWaterPumping) * pricePerM3);
  return {
    dateCanon,
    dateFrom,
    dateTo,
    billTo,
    description,
    currentMeter,
    previousMeter,
    unitsUsed,
    directWaterPumping,
    pricePerM3,
    currentBilling,
  };
}

function parseMeterBillsBalanceFromBody(p, isOwner) {
  if (!isOwner) return null;
  const raw = p?.balance;
  if (raw === undefined || raw === null || String(raw).trim() === "") return 0;
  try {
    return parseRoseNonNegativeField(raw, "Balance");
  } catch (error) {
    const err = new Error(error.message || "Invalid balance.");
    err.status = 400;
    throw err;
  }
}

function parseMeterBillsMoneyPaidFromBody(p, isOwner) {
  if (!isOwner) return null;
  const raw = p?.money_paid;
  if (raw === undefined || raw === null || String(raw).trim() === "") return 0;
  try {
    return parseRoseNonNegativeField(raw, "Money paid during the billing period");
  } catch (error) {
    const err = new Error(error.message || "Invalid money paid.");
    err.status = 400;
    throw err;
  }
}

function meterBillsTotalsFromEntry(currentBilling, balance, overpaymentCf = 0) {
  const bal = roundMoney(Number(balance) || 0);
  const cf = roundMoney(Math.max(0, Number(overpaymentCf) || 0));
  const totalBilling = roundMoney(Math.max(0, (Number(currentBilling) || 0) + bal - cf));
  return { balance: bal, overpaymentCf: cf, totalBilling };
}

function waterBillsOverpaymentFromEntry(currentBilling, balance, overpaymentCf, moneyPaid) {
  const dueBeforePay = (Number(currentBilling) || 0) + (Number(balance) || 0) - (Number(overpaymentCf) || 0);
  return roundMoney(Math.max(0, (Number(moneyPaid) || 0) - dueBeforePay));
}

async function previousBillsOverpaymentCf(tableName, recipientId, excludeId = null) {
  const rows = await all(`SELECT * FROM ${tableName} WHERE recipient_id = ? ORDER BY id ASC`, [recipientId]);
  const filtered = excludeId == null ? rows : rows.filter((r) => Number(r.id) !== Number(excludeId));
  if (!filtered.length) return 0;
  const prev = filtered[filtered.length - 1];
  return waterBillsOverpaymentFromEntry(
    prev.current_billing,
    prev.balance,
    prev.overpayment_cf,
    prev.money_paid
  );
}

app.get("/api/meter-bill-recipients", auth, allowRoles("owner"), async (req, res) => {
  if (!meterBillsTenantEnabled()) return res.json([]);
  await ensureMeterBillRecipientsSeeded();
  const rows = await all("SELECT * FROM meter_bill_recipients ORDER BY id ASC");
  res.json(rows);
});

app.post("/api/meter-bill-recipients", auth, allowRoles("owner"), async (req, res) => {
  if (!meterBillsTenantEnabled()) {
    return res.status(403).json({ error: "Bill recipients are not available for this workspace." });
  }
  await ensureMeterBillRecipientsSeeded();
  const name = String(req.body?.name || "").trim();
  if (!name) return res.status(400).json({ error: "Recipient name is required." });
  const nowIso = new Date().toISOString();
  const result = await run(
    "INSERT INTO meter_bill_recipients (name, created_by, created_at, updated_at) VALUES (?, ?, ?, ?)",
    [name, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true, id: result.lastID, name });
});

function mountBillsEntriesApi(routeSlug, tableName, options = {}) {
  const trackMoneyPaid = Boolean(options.trackMoneyPaid);
  const trackDirectWaterPumping = Boolean(options.trackDirectWaterPumping);
  const trackOverpaymentCf = Boolean(options.trackOverpaymentCf);
  const base = `/api/${routeSlug}`;
  app.get(base, auth, allowRoles("owner"), async (req, res) => {
    const recipientId = await resolveMeterBillRecipientIdForRequest(req);
    if (recipientId == null) return res.status(400).json({ error: "recipient_id is required." });
    const rows = await all(`SELECT * FROM ${tableName} WHERE recipient_id = ? ORDER BY id DESC`, [recipientId]);
    res.json(rows);
  });
  app.post(base, auth, allowRoles("owner"), async (req, res) => {
    const recipientId = await resolveMeterBillRecipientIdForRequest(req);
    if (recipientId == null) return res.status(400).json({ error: "recipient_id is required." });
    let parsed;
    try {
      parsed = parseMeterBillsEntryBody(req.body || {}, options);
    } catch (error) {
      return res.status(error.status || 400).json({ error: error.message });
    }
    let billTo = parsed.billTo;
    if (!billTo) {
      const recipient = await get("SELECT name FROM meter_bill_recipients WHERE id = ?", [recipientId]);
      billTo = String(recipient?.name || "").trim();
    }
    const isOwner = req.user.role === "owner";
    const balance = isOwner ? parseMeterBillsBalanceFromBody(req.body, true) : 0;
    const moneyPaid = trackMoneyPaid && isOwner ? parseMeterBillsMoneyPaidFromBody(req.body, true) : 0;
    let overpaymentCf = 0;
    if (trackOverpaymentCf) {
      if (req.body?.overpayment_cf !== undefined && req.body?.overpayment_cf !== null && String(req.body.overpayment_cf).trim() !== "") {
        try {
          overpaymentCf = parseRoseNonNegativeField(req.body.overpayment_cf, "Overpayment balance C/F");
        } catch (error) {
          return res.status(400).json({ error: error.message });
        }
      } else {
        overpaymentCf = await previousBillsOverpaymentCf(tableName, recipientId);
      }
    }
    const totals = meterBillsTotalsFromEntry(parsed.currentBilling, balance, overpaymentCf);
    const nowIso = new Date().toISOString();
    const insertCols = [
      "date",
      "date_from",
      "date_to",
      "bill_to",
      "description",
      "current_meter_reading",
      "previous_meter_reading",
      "units_used",
      "price_per_m3",
      "current_billing",
      "balance",
      "total_billing",
      "recipient_id",
      "created_by",
      "created_at",
      "updated_at",
    ];
    const insertVals = [
      parsed.dateCanon,
      parsed.dateFrom,
      parsed.dateTo,
      billTo,
      parsed.description,
      parsed.currentMeter,
      parsed.previousMeter,
      parsed.unitsUsed,
      parsed.pricePerM3,
      parsed.currentBilling,
      totals.balance,
      totals.totalBilling,
      recipientId,
      req.user.username,
      nowIso,
      nowIso,
    ];
    if (trackMoneyPaid) {
      insertCols.splice(11, 0, "money_paid");
      insertVals.splice(11, 0, moneyPaid);
    }
    if (trackOverpaymentCf) {
      // Insert after balance (before total_billing). Indices shift if money_paid was inserted.
      const balIdx = insertCols.indexOf("balance");
      insertCols.splice(balIdx + 1, 0, "overpayment_cf");
      insertVals.splice(balIdx + 1, 0, totals.overpaymentCf);
    }
    if (trackDirectWaterPumping) {
      insertCols.splice(8, 0, "direct_water_pumping");
      insertVals.splice(8, 0, parsed.directWaterPumping);
    }
    const placeholders = insertCols.map(() => "?").join(", ");
    await run(
      `INSERT INTO ${tableName} (${insertCols.join(", ")}) VALUES (${placeholders})`,
      insertVals
    );
    res.json({ ok: true });
  });
  app.put(`${base}/:id`, auth, allowRoles("owner"), async (req, res) => {
    const id = Number(req.params.id);
    const existing = await get(`SELECT * FROM ${tableName} WHERE id = ?`, [id]);
    if (!existing) return res.status(404).json({ error: "Record not found." });
    let parsed;
    try {
      parsed = parseMeterBillsEntryBody(req.body || {}, options);
    } catch (error) {
      return res.status(error.status || 400).json({ error: error.message });
    }
    const isOwner = req.user.role === "owner";
    let balance = Number(existing.balance) || 0;
    let moneyPaid = Number(existing.money_paid) || 0;
    let overpaymentCf = Number(existing.overpayment_cf) || 0;
    if (isOwner) {
      const parsedBalance = parseMeterBillsBalanceFromBody(req.body, true);
      balance = parsedBalance == null ? balance : parsedBalance;
      if (trackMoneyPaid) {
        const parsedMoneyPaid = parseMeterBillsMoneyPaidFromBody(req.body, true);
        moneyPaid = parsedMoneyPaid == null ? moneyPaid : parsedMoneyPaid;
      }
      if (trackOverpaymentCf) {
        if (req.body?.overpayment_cf !== undefined && req.body?.overpayment_cf !== null && String(req.body.overpayment_cf).trim() !== "") {
          try {
            overpaymentCf = parseRoseNonNegativeField(req.body.overpayment_cf, "Overpayment balance C/F");
          } catch (error) {
            return res.status(400).json({ error: error.message });
          }
        } else {
          overpaymentCf = await previousBillsOverpaymentCf(tableName, existing.recipient_id, id);
        }
      }
    }
    const totals = meterBillsTotalsFromEntry(parsed.currentBilling, balance, overpaymentCf);
    const updateSets = [
      "date = ?",
      "date_from = ?",
      "date_to = ?",
      "bill_to = ?",
      "description = ?",
      "current_meter_reading = ?",
      "previous_meter_reading = ?",
      "units_used = ?",
      "price_per_m3 = ?",
      "current_billing = ?",
    ];
    const updateVals = [
      parsed.dateCanon,
      parsed.dateFrom,
      parsed.dateTo,
      parsed.billTo,
      parsed.description,
      parsed.currentMeter,
      parsed.previousMeter,
      parsed.unitsUsed,
      parsed.pricePerM3,
      parsed.currentBilling,
    ];
    if (trackDirectWaterPumping) {
      updateSets.splice(8, 0, "direct_water_pumping = ?");
      updateVals.splice(8, 0, parsed.directWaterPumping);
    }
    if (trackMoneyPaid) {
      updateSets.push("money_paid = ?");
      updateVals.push(moneyPaid);
    }
    if (trackOverpaymentCf) {
      updateSets.push("overpayment_cf = ?");
      updateVals.push(totals.overpaymentCf);
    }
    updateSets.push("balance = ?", "total_billing = ?", "updated_at = ?");
    updateVals.push(totals.balance, totals.totalBilling, new Date().toISOString(), id);
    await run(`UPDATE ${tableName} SET ${updateSets.join(", ")} WHERE id = ?`, updateVals);
    res.json({ ok: true });
  });
  app.delete(`${base}/:id`, auth, allowRoles("owner"), async (req, res) => {
    const result = await run(`DELETE FROM ${tableName} WHERE id = ?`, [Number(req.params.id)]);
    if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
    res.json({ ok: true });
  });
}

mountBillsEntriesApi("water-bills", "water_bills_entries", {
  trackDirectWaterPumping: true,
  trackMoneyPaid: true,
  trackOverpaymentCf: true,
});
mountBillsEntriesApi("electricity-bills", "electricity_bills_entries", {
  trackMoneyPaid: true,
  trackOverpaymentCf: true,
});

/* â”€â”€ Credit Accounts (Amana & Ufaray â€“ owner and employee) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */

app.get("/api/credit-accounts", auth, allowRoles("owner", "employee"), async (req, res) => {
  const rows = await all("SELECT * FROM credit_accounts ORDER BY id ASC");
  res.json(rows);
});

app.post("/api/credit-accounts", auth, allowRoles("owner", "employee"), async (req, res) => {
  const name = String(req.body?.name || "").trim();
  if (!name) return res.status(400).json({ error: "Account name is required." });
  const nowIso = new Date().toISOString();
  const result = await run(
    `INSERT INTO credit_accounts (name, created_by, created_at) VALUES (?, ?, ?)`,
    [name, req.user.username, nowIso]
  );
  res.json({ ok: true, id: result.lastID });
});

app.delete("/api/credit-accounts/:id", auth, allowRoles("owner"), async (req, res) => {
  const id = Number(req.params.id);
  await run("DELETE FROM credit_entries WHERE account_id = ?", [id]);
  const result = await run("DELETE FROM credit_accounts WHERE id = ?", [id]);
  if (result.changes === 0) return res.status(404).json({ error: "Account not found." });
  res.json({ ok: true });
});

app.get("/api/credit-entries", auth, allowRoles("owner", "employee"), async (_req, res) => {
  const rows = await all("SELECT * FROM credit_entries ORDER BY id DESC");
  res.json(rows);
});

app.post("/api/credit-entries", auth, allowRoles("owner", "employee"), async (req, res) => {
  const p = req.body || {};
  const accountId = Number(p.account_id);
  if (!Number.isFinite(accountId) || accountId < 1) return res.status(400).json({ error: "Valid account_id is required." });
  const account = await get("SELECT id FROM credit_accounts WHERE id = ?", [accountId]);
  if (!account) return res.status(400).json({ error: "Credit account not found." });
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  let quantity, unitPrice, moneyIn, moneyOut;
  try {
    quantity = parseRoseNonNegativeField(p.quantity, "Quantity");
    unitPrice = parseRoseNonNegativeField(p.unit_price, "Unit price");
    moneyIn = parseRoseNonNegativeField(p.money_in, "Money in");
    moneyOut = parseRoseNonNegativeField(p.money_out, "Money out");
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  const nowIso = new Date().toISOString();
  await run(
    `INSERT INTO credit_entries (account_id, date, description, quantity, unit_price, money_in, money_out, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [accountId, dateCanon, description, quantity, unitPrice, moneyIn, moneyOut, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true });
});

app.put("/api/credit-entries/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await get("SELECT * FROM credit_entries WHERE id = ?", [id]);
  if (!existing) return res.status(404).json({ error: "Record not found." });
  const p = req.body || {};
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  let quantity, unitPrice, moneyIn, moneyOut;
  try {
    quantity = parseRoseNonNegativeField(p.quantity, "Quantity");
    unitPrice = parseRoseNonNegativeField(p.unit_price, "Unit price");
    moneyIn = parseRoseNonNegativeField(p.money_in, "Money in");
    moneyOut = parseRoseNonNegativeField(p.money_out, "Money out");
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  await run(
    `UPDATE credit_entries SET date=?, description=?, quantity=?, unit_price=?, money_in=?, money_out=?, updated_at=? WHERE id=?`,
    [dateCanon, description, quantity, unitPrice, moneyIn, moneyOut, new Date().toISOString(), id]
  );
  res.json({ ok: true });
});

app.delete("/api/credit-entries/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const result = await run("DELETE FROM credit_entries WHERE id = ?", [Number(req.params.id)]);
  if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
  res.json({ ok: true });
});

/* â”€â”€ Monthly Records (Amana & Ufaray â€“ owner only) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */

app.get("/api/monthly-records", auth, allowRoles("owner"), async (_req, res) => {
  try {
    if (!monthlyRecordsTenantAllowed()) {
      return res.json({
        records: [],
        currentMonthKey: null,
        currentMonthLabel: null,
        currentClosed: false,
        preview: null,
      });
    }
    const records = await all("SELECT * FROM monthly_records ORDER BY month_key DESC");
    const today = todayDMY();
    const currentMonthKey = monthKeyFromDMY(today);
    const currentMonthLabel = currentMonthKey ? monthShortLabelFromKey(currentMonthKey) : null;
    const existing = currentMonthKey
      ? await get("SELECT id FROM monthly_records WHERE month_key = ?", [currentMonthKey])
      : null;
    const preview = await computeMonthlyRecordsSnapshot();
    res.json({
      records,
      currentMonthKey,
      currentMonthLabel,
      currentClosed: !!existing,
      preview,
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not load monthly records." });
  }
});

app.post("/api/monthly-records/close", auth, allowRoles("owner"), async (req, res) => {
  try {
    if (!monthlyRecordsTenantAllowed()) {
      return res.status(400).json({ error: "Monthly records are only available for Amana and Ufaray." });
    }
    const today = todayDMY();
    let monthKey = String(req.body?.month_key || "").trim();
    if (!monthKey) monthKey = monthKeyFromDMY(today);
    if (!monthKey) return res.status(400).json({ error: "Could not determine month to close." });
    const dup = await get("SELECT id FROM monthly_records WHERE month_key = ?", [monthKey]);
    if (dup) {
      return res.status(400).json({
        error: `${monthShortLabelFromKey(monthKey)} is already closed and saved.`,
      });
    }
    const snap = await computeMonthlyRecordsSnapshot(monthKey);
    const nowIso = new Date().toISOString();
    const result = await run(
      `INSERT INTO monthly_records (month_key, month_label, combined_profit, expenditure, balance, closed_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        monthKey,
        monthShortLabelFromKey(monthKey),
        snap.combinedProfit,
        snap.expenditure,
        snap.rawBalance,
        nowIso,
        req.user.username,
      ]
    );
    res.json({
      ok: true,
      id: result.lastID,
      record: {
        month_key: monthKey,
        month_label: monthShortLabelFromKey(monthKey),
        combined_profit: snap.combinedProfit,
        expenditure: snap.expenditure,
        balance: snap.rawBalance,
        closed_at: nowIso,
      },
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not close monthly records." });
  }
});

/* â”€â”€ Loan Repayments (Amana & Ufaray â€“ owner only) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */

function parseLoanRepaymentMonthKey(val) {
  const s = String(val || "").trim();
  if (!/^\d{4}-\d{2}$/.test(s)) return null;
  const mo = Number(s.slice(5, 7));
  if (mo < 1 || mo > 12) return null;
  return s;
}

function parseLoanRepaymentAmount(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  return roundMoney(n);
}

app.get("/api/loan-repayments", auth, allowRoles("owner"), async (_req, res) => {
  try {
    if (!monthlyRecordsTenantAllowed()) return res.json([]);
    const rows = await all("SELECT * FROM loan_repayments ORDER BY month_key DESC, id DESC");
    res.json(rows);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not load loan repayments." });
  }
});

app.get("/api/loan-repayments/balance-preview", auth, allowRoles("owner"), async (req, res) => {
  try {
    if (!monthlyRecordsTenantAllowed()) {
      return res.status(400).json({ error: "Loan repayments are only available for Amana and Ufaray." });
    }
    let monthKey = parseLoanRepaymentMonthKey(req.query?.month_key);
    if (!monthKey) monthKey = monthKeyFromDMY(todayDMY());
    if (!monthKey) return res.status(400).json({ error: "Invalid month." });
    const rawBalance = roundMoney(await computeOwnerBalanceRemaining(monthKey));
    const loanRepaymentTotal = roundMoney(await sumLoanRepaymentsForMonth(monthKey));
    const closed = await get("SELECT id FROM monthly_records WHERE month_key = ?", [monthKey]);
    res.json({
      monthKey,
      monthLabel: monthShortLabelFromKey(monthKey),
      combinedProfit: roundMoney(await computeCombinedAccumulatedProfitTotal(monthKey)),
      expenditure: roundMoney(await computeTotalExpenditureMoneyOut(monthKey)),
      rawBalance,
      loanRepaymentTotal,
      effectiveBalance: roundMoney(rawBalance + loanRepaymentTotal),
      monthClosed: !!closed,
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not load balance preview." });
  }
});

app.post("/api/loan-repayments", auth, allowRoles("owner"), async (req, res) => {
  try {
    if (!monthlyRecordsTenantAllowed()) {
      return res.status(400).json({ error: "Loan repayments are only available for Amana and Ufaray." });
    }
    const monthKey = parseLoanRepaymentMonthKey(req.body?.month_key);
    if (!monthKey) return res.status(400).json({ error: "Month is required (YYYY-MM)." });
    const amount = parseLoanRepaymentAmount(req.body?.amount);
    if (amount == null) return res.status(400).json({ error: "Amount must be greater than zero." });
    const note = String(req.body?.note || "").trim();
    const nowIso = new Date().toISOString();
    const result = await run(
      `INSERT INTO loan_repayments (month_key, amount, note, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [monthKey, amount, note, req.user.username, nowIso, nowIso]
    );
    res.json({ ok: true, id: result.lastID });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not save loan repayment." });
  }
});

app.put("/api/loan-repayments/:id", auth, allowRoles("owner"), async (req, res) => {
  try {
    if (!monthlyRecordsTenantAllowed()) {
      return res.status(400).json({ error: "Loan repayments are only available for Amana and Ufaray." });
    }
    const id = Number(req.params.id);
    const existing = await get("SELECT * FROM loan_repayments WHERE id = ?", [id]);
    if (!existing) return res.status(404).json({ error: "Record not found." });
    const monthKey = parseLoanRepaymentMonthKey(req.body?.month_key);
    if (!monthKey) return res.status(400).json({ error: "Month is required (YYYY-MM)." });
    const amount = parseLoanRepaymentAmount(req.body?.amount);
    if (amount == null) return res.status(400).json({ error: "Amount must be greater than zero." });
    const note = String(req.body?.note || "").trim();
    await run(
      `UPDATE loan_repayments SET month_key = ?, amount = ?, note = ?, updated_at = ? WHERE id = ?`,
      [monthKey, amount, note, new Date().toISOString(), id]
    );
    res.json({ ok: true });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not update loan repayment." });
  }
});

app.delete("/api/loan-repayments/:id", auth, allowRoles("owner"), async (req, res) => {
  try {
    if (!monthlyRecordsTenantAllowed()) {
      return res.status(400).json({ error: "Loan repayments are only available for Amana and Ufaray." });
    }
    const result = await run("DELETE FROM loan_repayments WHERE id = ?", [Number(req.params.id)]);
    if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
    res.json({ ok: true });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not delete loan repayment." });
  }
});

app.get("/api/pigs", auth, allowRoles("owner", "employee"), async (req, res) => {
  const rows =
    req.user.role === "owner"
      ? await all("SELECT * FROM pigs_entries ORDER BY id DESC")
      : await all("SELECT * FROM pigs_entries WHERE created_by = ? ORDER BY id DESC", [req.user.username]);
  res.json(rows);
});

app.post("/api/pigs", auth, allowRoles("owner", "employee"), async (req, res) => {
  const p = req.body || {};
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const lotNo = String(p.lot_no || "").trim();
  const numPigs = Math.max(0, Math.floor(Number(p.num_pigs) || 0));
  const description = String(p.description || "").trim();
  let moneyIn, moneyOut;
  try {
    moneyIn = parseRoseNonNegativeField(p.money_in, "Money in");
    moneyOut = parseRoseNonNegativeField(p.money_out, "Money out");
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  const nowIso = new Date().toISOString();
  await run(
    `INSERT INTO pigs_entries (date, lot_no, num_pigs, description, money_in, money_out, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [dateCanon, lotNo, numPigs, description, moneyIn, moneyOut, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true });
});

app.put("/api/pigs/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const id = Number(req.params.id);
  const existing =
    req.user.role === "owner"
      ? await get("SELECT * FROM pigs_entries WHERE id = ?", [id])
      : await get("SELECT * FROM pigs_entries WHERE id = ? AND created_by = ?", [id, req.user.username]);
  if (!existing) return res.status(404).json({ error: "Record not found." });
  const p = req.body || {};
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const lotNo = String(p.lot_no || "").trim();
  const numPigs = Math.max(0, Math.floor(Number(p.num_pigs) || 0));
  const description = String(p.description || "").trim();
  let moneyIn, moneyOut;
  try {
    moneyIn = parseRoseNonNegativeField(p.money_in, "Money in");
    moneyOut = parseRoseNonNegativeField(p.money_out, "Money out");
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  await run(
    `UPDATE pigs_entries SET date = ?, lot_no = ?, num_pigs = ?, description = ?, money_in = ?, money_out = ?, updated_at = ? WHERE id = ?`,
    [dateCanon, lotNo, numPigs, description, moneyIn, moneyOut, new Date().toISOString(), id]
  );
  res.json({ ok: true });
});

function normalizeAutogasStatus(value) {
  const s = String(value ?? "").trim().toLowerCase();
  if (!s) return "pending";
  if (s === "pending" || s === "delivered" || s === "taken") return s;
  return null;
}

function requireAutogasTenant(res) {
  if (activeTenant() !== "autogas") {
    res.status(403).json({ error: "This feature is only available in Autogas kits & Cylinders." });
    return false;
  }
  return true;
}

app.get("/api/autogas", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!requireAutogasTenant(res)) return;
  const rows = await all("SELECT * FROM autogas_entries ORDER BY id DESC");
  res.json(rows);
});

app.post("/api/autogas", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!requireAutogasTenant(res)) return;
  const p = req.body || {};
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  if (!description) return res.status(400).json({ error: "Description is required." });
  const kitTracking = String(p.kit_tracking_no != null ? p.kit_tracking_no : p.china_tracking_no || "").trim();
  const cylinderTracking = String(p.cylinder_tracking_no || "").trim();
  const lpgCableTracking = String(p.lpg_diagnosis_cable_tracking_no || "").trim();
  const kenyaWaybill = String(p.kenya_waybill || "").trim();
  const containerDetails = String(p.container_details || "").trim();
  const status = normalizeAutogasStatus(p.status);
  if (!status) return res.status(400).json({ error: "Status must be pending, delivered, or taken." });
  let amountUsd, amountKsh, expectedCbm;
  try {
    amountUsd = parseRoseNonNegativeField(p.amount_usd ?? 0, "Amount paid in dollars");
    amountKsh = parseRoseNonNegativeField(p.amount_ksh ?? 0, "Amount in Ksh");
    expectedCbm = parseRoseNonNegativeField(p.expected_cbm ?? 0, "Expected CBM");
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  const nowIso = new Date().toISOString();
  await run(
    `INSERT INTO autogas_entries (date, description, amount_usd, amount_ksh, china_tracking_no, kit_tracking_no, cylinder_tracking_no, lpg_diagnosis_cable_tracking_no, kenya_waybill, container_details, expected_cbm, status, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [dateCanon, description, amountUsd, amountKsh, kitTracking, kitTracking, cylinderTracking, lpgCableTracking, kenyaWaybill, containerDetails, expectedCbm, status, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true });
});

app.put("/api/autogas/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!requireAutogasTenant(res)) return;
  const id = Number(req.params.id);
  const existing = await get("SELECT * FROM autogas_entries WHERE id = ?", [id]);
  if (!existing) return res.status(404).json({ error: "Record not found." });
  const p = req.body || {};
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  if (!description) return res.status(400).json({ error: "Description is required." });
  const kitTracking = String(p.kit_tracking_no != null ? p.kit_tracking_no : p.china_tracking_no || "").trim();
  const cylinderTracking = String(p.cylinder_tracking_no || "").trim();
  const lpgCableTracking = String(p.lpg_diagnosis_cable_tracking_no || "").trim();
  const kenyaWaybill = String(p.kenya_waybill || "").trim();
  const containerDetails = String(p.container_details || "").trim();
  const status = normalizeAutogasStatus(p.status);
  if (!status) return res.status(400).json({ error: "Status must be pending, delivered, or taken." });
  let amountUsd, amountKsh, expectedCbm;
  try {
    amountUsd = parseRoseNonNegativeField(p.amount_usd ?? 0, "Amount paid in dollars");
    amountKsh = parseRoseNonNegativeField(p.amount_ksh ?? 0, "Amount in Ksh");
    expectedCbm = parseRoseNonNegativeField(p.expected_cbm ?? 0, "Expected CBM");
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  await run(
    `UPDATE autogas_entries SET date = ?, description = ?, amount_usd = ?, amount_ksh = ?, china_tracking_no = ?, kit_tracking_no = ?, cylinder_tracking_no = ?, lpg_diagnosis_cable_tracking_no = ?, kenya_waybill = ?, container_details = ?, expected_cbm = ?, status = ?, updated_at = ? WHERE id = ?`,
    [dateCanon, description, amountUsd, amountKsh, kitTracking, kitTracking, cylinderTracking, lpgCableTracking, kenyaWaybill, containerDetails, expectedCbm, status, new Date().toISOString(), id]
  );
  res.json({ ok: true });
});

app.delete("/api/autogas/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!requireAutogasTenant(res)) return;
  const result = await run("DELETE FROM autogas_entries WHERE id = ?", [Number(req.params.id)]);
  if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
  res.json({ ok: true });
});

app.delete("/api/pigs/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const result =
    req.user.role === "owner"
      ? await run("DELETE FROM pigs_entries WHERE id = ?", [Number(req.params.id)])
      : await run("DELETE FROM pigs_entries WHERE id = ? AND created_by = ?", [Number(req.params.id), req.user.username]);
  if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
  res.json({ ok: true });
});

function sparkPlugsInStock(numberOfPlugs, sold) {
  return Math.max(0, Math.floor(Number(numberOfPlugs) || 0) - Math.floor(Number(sold) || 0));
}

function requireSparkPlugsTenant(res) {
  if (activeTenant() !== "spark-plugs") {
    res.status(403).json({ error: "Spark Plugs inventory is only available in the Spark Plugs workspace." });
    return false;
  }
  return true;
}

function parseSparkPlugsPayload(p) {
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) throw new Error("Invalid date. Use DD/MM/YYYY.");
  const make = String(p.make || "").trim();
  const model = String(p.model || "").trim();
  if (!make) throw new Error("Make is required.");
  if (!model) throw new Error("Model is required.");
  const modelCode = String(p.model_code || "").trim();
  const modelYrRange = String(p.model_yr_range || "").trim();
  const partNumber = String(p.part_number || "").trim();
  const masumaPartNo = String(p.masuma_part_no || "").trim();
  const buyingPrice = Math.max(0, Number(p.buying_price) || 0);
  const sellingPrice = Math.max(0, Number(p.selling_price) || 0);
  const extraInfo = String(p.extra_info || "").trim();
  const numberOfPlugs = Math.max(0, Math.floor(Number(p.number_of_plugs) || 0));
  const plugSetQuantity = Math.max(0, Math.floor(Number(p.plug_set_quantity) || 0));
  const sold = Math.max(0, Math.floor(Number(p.sold) || 0));
  if (sold > numberOfPlugs) throw new Error("Sold cannot exceed number of plugs.");
  return {
    dateCanon,
    make,
    model,
    modelCode,
    modelYrRange,
    partNumber,
    masumaPartNo,
    buyingPrice,
    sellingPrice,
    extraInfo,
    numberOfPlugs,
    plugSetQuantity,
    sold,
  };
}

function sparkPlugsRowDto(row) {
  const numberOfPlugs = Math.floor(Number(row.number_of_plugs) || 0);
  const plugSetQuantity = Math.floor(Number(row.plug_set_quantity) || 0);
  const sold = Math.floor(Number(row.sold) || 0);
  const buyingPrice = Math.max(0, Number(row.buying_price) || 0);
  const sellingPrice = Math.max(0, Number(row.selling_price) || 0);
  return {
    ...row,
    number_of_plugs: numberOfPlugs,
    plug_set_quantity: plugSetQuantity,
    buying_price: buyingPrice,
    selling_price: sellingPrice,
    sold,
    in_stock: sparkPlugsInStock(numberOfPlugs, sold),
  };
}

app.get("/api/spark-plugs", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!requireSparkPlugsTenant(res)) return;
  const rows = await all("SELECT * FROM spark_plugs_inventory ORDER BY id DESC");
  res.json(rows.map(sparkPlugsRowDto));
});

app.post("/api/spark-plugs", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!requireSparkPlugsTenant(res)) return;
  let fields;
  try {
    fields = parseSparkPlugsPayload(req.body || {});
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  const nowIso = new Date().toISOString();
  await run(
    `INSERT INTO spark_plugs_inventory (date, make, model, model_code, model_yr_range, number_of_plugs, plug_set_quantity, part_number, masuma_part_no, buying_price, selling_price, extra_info, sold, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      fields.dateCanon,
      fields.make,
      fields.model,
      fields.modelCode,
      fields.modelYrRange,
      fields.numberOfPlugs,
      fields.plugSetQuantity,
      fields.partNumber,
      fields.masumaPartNo,
      fields.buyingPrice,
      fields.sellingPrice,
      fields.extraInfo,
      fields.sold,
      req.user.username,
      nowIso,
      nowIso,
    ]
  );
  res.json({ ok: true });
});

app.put("/api/spark-plugs/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!requireSparkPlugsTenant(res)) return;
  const id = Number(req.params.id);
  const existing = await get("SELECT * FROM spark_plugs_inventory WHERE id = ?", [id]);
  if (!existing) return res.status(404).json({ error: "Record not found." });
  let fields;
  try {
    fields = parseSparkPlugsPayload(req.body || {});
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  await run(
    `UPDATE spark_plugs_inventory SET date = ?, make = ?, model = ?, model_code = ?, model_yr_range = ?, number_of_plugs = ?, plug_set_quantity = ?, part_number = ?, masuma_part_no = ?, buying_price = ?, selling_price = ?, extra_info = ?, sold = ?, updated_at = ? WHERE id = ?`,
  [
      fields.dateCanon,
      fields.make,
      fields.model,
      fields.modelCode,
      fields.modelYrRange,
      fields.numberOfPlugs,
      fields.plugSetQuantity,
      fields.partNumber,
      fields.masumaPartNo,
      fields.buyingPrice,
      fields.sellingPrice,
      fields.extraInfo,
      fields.sold,
      new Date().toISOString(),
      id,
    ]
  );
  res.json({ ok: true });
});

app.delete("/api/spark-plugs/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!requireSparkPlugsTenant(res)) return;
  const result =
    req.user.role === "owner"
      ? await run("DELETE FROM spark_plugs_inventory WHERE id = ?", [Number(req.params.id)])
      : await run("DELETE FROM spark_plugs_inventory WHERE id = ? AND created_by = ?", [
          Number(req.params.id),
          req.user.username,
        ]);
  if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
  res.json({ ok: true });
});

app.get("/api/weigh-bridge", auth, allowRoles("owner"), async (req, res) => {
  const rows = await all("SELECT * FROM weigh_bridge_entries ORDER BY id DESC");
  res.json(rows);
});

app.post("/api/weigh-bridge", auth, allowRoles("owner"), async (req, res) => {
  const p = req.body || {};
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  let qty, amount, ufarayKsh, amanaKsh;
  try {
    qty = parseRoseNonNegativeField(p.qty ?? 0, "Qty");
    amount = parseRoseNonNegativeField(p.amount ?? 0, "Amount");
    ufarayKsh = parseRoseNonNegativeField(p.ufaray_ksh ?? 0, "Ufaray Ksh");
    amanaKsh = parseRoseNonNegativeField(p.amana_ksh ?? 0, "Amana Ksh");
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  const nowIso = new Date().toISOString();
  await run(
    `INSERT INTO weigh_bridge_entries (date, description, qty, amount, ufaray, ufaray_ksh, amana, amana_ksh, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [dateCanon, description, qty, amount, 0, ufarayKsh, 0, amanaKsh, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true });
});

app.put("/api/weigh-bridge/:id", auth, allowRoles("owner"), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await get("SELECT * FROM weigh_bridge_entries WHERE id = ?", [id]);
  if (!existing) return res.status(404).json({ error: "Record not found." });
  const p = req.body || {};
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  let qty, amount, ufarayKsh, amanaKsh;
  try {
    qty = parseRoseNonNegativeField(p.qty ?? 0, "Qty");
    amount = parseRoseNonNegativeField(p.amount ?? 0, "Amount");
    ufarayKsh = parseRoseNonNegativeField(p.ufaray_ksh ?? 0, "Ufaray Ksh");
    amanaKsh = parseRoseNonNegativeField(p.amana_ksh ?? 0, "Amana Ksh");
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  await run(
    `UPDATE weigh_bridge_entries SET date = ?, description = ?, qty = ?, amount = ?, ufaray = ?, ufaray_ksh = ?, amana = ?, amana_ksh = ?, updated_at = ? WHERE id = ?`,
    [dateCanon, description, qty, amount, 0, ufarayKsh, 0, amanaKsh, new Date().toISOString(), id]
  );
  res.json({ ok: true });
});

app.delete("/api/weigh-bridge/:id", auth, allowRoles("owner"), async (req, res) => {
  const result = await run("DELETE FROM weigh_bridge_entries WHERE id = ?", [Number(req.params.id)]);
  if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
  res.json({ ok: true });
});

const WEIGH_BRIDGE_DAILY_WITHDRAWAL_KES = 2000;

function dmyPartsToUtcDate(parts) {
  return new Date(Date.UTC(parts.y, parts.m - 1, parts.d));
}

function utcDateToDmy(date) {
  const d = date.getUTCDate();
  const m = date.getUTCMonth() + 1;
  const y = date.getUTCFullYear();
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
}

/** Persist KES 2,000 for every calendar day after the latest weigh-bridge entry through today. */
async function ensureWeighBridgeWithdrawals(username = "") {
  const latest = await get(
    `SELECT date FROM weigh_bridge_entries
     ORDER BY substr(date, 7, 4) DESC, substr(date, 4, 2) DESC, substr(date, 1, 2) DESC
     LIMIT 1`
  );
  if (!latest?.date) {
    return await all("SELECT * FROM weigh_bridge_withdrawals ORDER BY substr(date, 7, 4) DESC, substr(date, 4, 2) DESC, substr(date, 1, 2) DESC");
  }
  const lastParts = parseSaleDateDMY(normalizeInventoryDate(latest.date) || latest.date);
  const todayParts = parseSaleDateDMY(todayDMY());
  if (!lastParts || !todayParts) {
    return await all("SELECT * FROM weigh_bridge_withdrawals ORDER BY substr(date, 7, 4) DESC, substr(date, 4, 2) DESC, substr(date, 1, 2) DESC");
  }
  const lastUtc = dmyPartsToUtcDate(lastParts);
  const todayUtc = dmyPartsToUtcDate(todayParts);
  const dayMs = 24 * 60 * 60 * 1000;
  const nowIso = new Date().toISOString();
  for (let t = lastUtc.getTime() + dayMs; t <= todayUtc.getTime(); t += dayMs) {
    const dateCanon = utcDateToDmy(new Date(t));
    const existing = await get("SELECT id FROM weigh_bridge_withdrawals WHERE date = ?", [dateCanon]);
    if (existing) continue;
    await run(
      "INSERT INTO weigh_bridge_withdrawals (date, amount, created_by, created_at) VALUES (?, ?, ?, ?)",
      [dateCanon, WEIGH_BRIDGE_DAILY_WITHDRAWAL_KES, username || "system", nowIso]
    );
  }
  return await all(
    "SELECT * FROM weigh_bridge_withdrawals ORDER BY substr(date, 7, 4) DESC, substr(date, 4, 2) DESC, substr(date, 1, 2) DESC"
  );
}

app.get("/api/weigh-bridge/withdrawals", auth, allowRoles("owner"), async (req, res) => {
  const rows = await ensureWeighBridgeWithdrawals(req.user.username);
  res.json(rows);
});

app.post("/api/weigh-bridge/withdrawals/sync", auth, allowRoles("owner"), async (req, res) => {
  const rows = await ensureWeighBridgeWithdrawals(req.user.username);
  const total = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  res.json({ ok: true, rows, total: roundMoney(total) });
});

function requireCarImportsTenant(res) {
  if (activeTenant() !== "car-imports") {
    res.status(403).json({ error: "This feature is only available in Car Imports Inventory." });
    return false;
  }
  return true;
}

app.get("/api/car-consignees", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!requireCarImportsTenant(res)) return;
  await migrateCarImportsConsigneeIds();
  const rows = await all("SELECT * FROM car_consignees ORDER BY id ASC");
  res.json(rows);
});

app.post("/api/car-consignees", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!requireCarImportsTenant(res)) return;
  const name = String(req.body?.name || "").trim();
  if (!name) return res.status(400).json({ error: "Consignee name is required." });
  const carMakeModel = String(req.body?.car_make_model || "").trim();
  const nowIso = new Date().toISOString();
  const result = await run(
    "INSERT INTO car_consignees (name, car_make_model, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    [name, carMakeModel, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true, id: result.lastID, name, car_make_model: carMakeModel });
});

app.put("/api/car-consignees/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!requireCarImportsTenant(res)) return;
  const id = Number(req.params.id);
  const existing = await get("SELECT * FROM car_consignees WHERE id = ?", [id]);
  if (!existing) return res.status(404).json({ error: "Consignee not found." });
  const name =
    req.body?.name !== undefined ? String(req.body.name || "").trim() : String(existing.name || "").trim();
  if (!name) return res.status(400).json({ error: "Consignee name is required." });
  const carMakeModel =
    req.body?.car_make_model !== undefined
      ? String(req.body.car_make_model || "").trim()
      : String(existing.car_make_model || "").trim();
  await run("UPDATE car_consignees SET name = ?, car_make_model = ?, updated_at = ? WHERE id = ?", [
    name,
    carMakeModel,
    new Date().toISOString(),
    id,
  ]);
  res.json({ ok: true, id, name, car_make_model: carMakeModel });
});

function mountCarDepositApi(routeSlug, tableName) {
  const base = `/api/${routeSlug}`;
  app.get(base, auth, allowRoles("owner", "employee"), async (req, res) => {
    if (!requireCarImportsTenant(res)) return;
    const consigneeId = await resolveCarConsigneeIdForRequest(req);
    if (consigneeId == null) return res.status(400).json({ error: "consignee_id is required." });
    const rows =
      req.user.role === "owner"
        ? await all(`SELECT * FROM ${tableName} WHERE consignee_id = ? ORDER BY id DESC`, [consigneeId])
        : await all(
            `SELECT * FROM ${tableName} WHERE consignee_id = ? AND created_by = ? ORDER BY id DESC`,
            [consigneeId, req.user.username]
          );
    res.json(rows);
  });
  app.post(base, auth, allowRoles("owner", "employee"), async (req, res) => {
    if (!requireCarImportsTenant(res)) return;
    const consigneeId = await resolveCarConsigneeIdForRequest(req);
    if (consigneeId == null) return res.status(400).json({ error: "consignee_id is required." });
    const p = req.body || {};
    const dateCanon = normalizeInventoryDate(p.date);
    if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
    let totalAmount, amountPaid;
    try {
      totalAmount = parseRoseNonNegativeField(p.total_amount ?? 0, "Total amount");
      amountPaid = parseRoseNonNegativeField(p.amount_paid ?? 0, "Amount paid");
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    if (amountPaid > totalAmount) {
      return res.status(400).json({ error: "Amount paid cannot be more than total amount." });
    }
    const unpaidBalance = roundMoney(Math.max(0, totalAmount - amountPaid));
    const nowIso = new Date().toISOString();
    await run(
      `INSERT INTO ${tableName} (date, total_amount, amount_paid, unpaid_balance, consignee_id, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [dateCanon, totalAmount, amountPaid, unpaidBalance, consigneeId, req.user.username, nowIso, nowIso]
    );
    res.json({ ok: true });
  });
  app.put(`${base}/:id`, auth, allowRoles("owner", "employee"), async (req, res) => {
    if (!requireCarImportsTenant(res)) return;
    const consigneeId = await resolveCarConsigneeIdForRequest(req);
    if (consigneeId == null) return res.status(400).json({ error: "consignee_id is required." });
    const id = Number(req.params.id);
    const existing =
      req.user.role === "owner"
        ? await get(`SELECT * FROM ${tableName} WHERE id = ? AND consignee_id = ?`, [id, consigneeId])
        : await get(`SELECT * FROM ${tableName} WHERE id = ? AND consignee_id = ? AND created_by = ?`, [
            id,
            consigneeId,
            req.user.username,
          ]);
    if (!existing) return res.status(404).json({ error: "Record not found." });
    const p = req.body || {};
    const dateCanon = normalizeInventoryDate(p.date);
    if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
    let totalAmount, amountPaid;
    try {
      totalAmount = parseRoseNonNegativeField(p.total_amount ?? 0, "Total amount");
      amountPaid = parseRoseNonNegativeField(p.amount_paid ?? 0, "Amount paid");
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    if (amountPaid > totalAmount) {
      return res.status(400).json({ error: "Amount paid cannot be more than total amount." });
    }
    const unpaidBalance = roundMoney(Math.max(0, totalAmount - amountPaid));
    await run(
      `UPDATE ${tableName} SET date = ?, total_amount = ?, amount_paid = ?, unpaid_balance = ?, updated_at = ? WHERE id = ? AND consignee_id = ?`,
      [dateCanon, totalAmount, amountPaid, unpaidBalance, new Date().toISOString(), id, consigneeId]
    );
    res.json({ ok: true });
  });
  app.delete(`${base}/:id`, auth, allowRoles("owner", "employee"), async (req, res) => {
    if (!requireCarImportsTenant(res)) return;
    const consigneeId = await resolveCarConsigneeIdForRequest(req);
    if (consigneeId == null) return res.status(400).json({ error: "consignee_id is required." });
    const result =
      req.user.role === "owner"
        ? await run(`DELETE FROM ${tableName} WHERE id = ? AND consignee_id = ?`, [
            Number(req.params.id),
            consigneeId,
          ])
        : await run(`DELETE FROM ${tableName} WHERE id = ? AND consignee_id = ? AND created_by = ?`, [
            Number(req.params.id),
            consigneeId,
            req.user.username,
          ]);
    if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
    res.json({ ok: true });
  });
}

mountCarDepositApi("car-customer-deposits", "car_customer_deposits");
mountCarDepositApi("car-japan-deposits", "car_japan_deposits");

app.get("/api/car-clearance-costs", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!requireCarImportsTenant(res)) return;
  const consigneeId = await resolveCarConsigneeIdForRequest(req);
  if (consigneeId == null) return res.status(400).json({ error: "consignee_id is required." });
  const rows =
    req.user.role === "owner"
      ? await all("SELECT * FROM car_clearance_costs WHERE consignee_id = ? ORDER BY id DESC", [consigneeId])
      : await all("SELECT * FROM car_clearance_costs WHERE consignee_id = ? AND created_by = ? ORDER BY id DESC", [
          consigneeId,
          req.user.username,
        ]);
  res.json(rows);
});

app.post("/api/car-clearance-costs", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!requireCarImportsTenant(res)) return;
  const consigneeId = await resolveCarConsigneeIdForRequest(req);
  if (consigneeId == null) return res.status(400).json({ error: "consignee_id is required." });
  const p = req.body || {};
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  let amount;
  try {
    amount = parseRoseNonNegativeField(p.amount ?? 0, "Amount");
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  const nowIso = new Date().toISOString();
  await run(
    `INSERT INTO car_clearance_costs (date, description, amount, consignee_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [dateCanon, description, amount, consigneeId, req.user.username, nowIso, nowIso]
  );
  res.json({ ok: true });
});

app.put("/api/car-clearance-costs/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!requireCarImportsTenant(res)) return;
  const consigneeId = await resolveCarConsigneeIdForRequest(req);
  if (consigneeId == null) return res.status(400).json({ error: "consignee_id is required." });
  const id = Number(req.params.id);
  const existing =
    req.user.role === "owner"
      ? await get("SELECT * FROM car_clearance_costs WHERE id = ? AND consignee_id = ?", [id, consigneeId])
      : await get("SELECT * FROM car_clearance_costs WHERE id = ? AND consignee_id = ? AND created_by = ?", [
          id,
          consigneeId,
          req.user.username,
        ]);
  if (!existing) return res.status(404).json({ error: "Record not found." });
  const p = req.body || {};
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const description = String(p.description || "").trim();
  let amount;
  try {
    amount = parseRoseNonNegativeField(p.amount ?? 0, "Amount");
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  await run(
    `UPDATE car_clearance_costs SET date = ?, description = ?, amount = ?, updated_at = ? WHERE id = ? AND consignee_id = ?`,
    [dateCanon, description, amount, new Date().toISOString(), id, consigneeId]
  );
  res.json({ ok: true });
});

app.delete("/api/car-clearance-costs/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  if (!requireCarImportsTenant(res)) return;
  const consigneeId = await resolveCarConsigneeIdForRequest(req);
  if (consigneeId == null) return res.status(400).json({ error: "consignee_id is required." });
  const result =
    req.user.role === "owner"
      ? await run("DELETE FROM car_clearance_costs WHERE id = ? AND consignee_id = ?", [
          Number(req.params.id),
          consigneeId,
        ])
      : await run("DELETE FROM car_clearance_costs WHERE id = ? AND consignee_id = ? AND created_by = ?", [
          Number(req.params.id),
          consigneeId,
          req.user.username,
        ]);
  if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
  res.json({ ok: true });
});

app.get("/api/sales/bags", auth, async (_req, res) => {
  const rows = await all("SELECT * FROM sales_bags ORDER BY id DESC");
  res.json(rows);
});

app.post("/api/sales/bags", auth, allowRoles("owner", "employee"), async (req, res) => {
  const p = req.body;
  const bagSize = Number(p.bag_size);
  const bagsSold = Number(p.bags_sold);
  const pricePerBag = Number(p.price_per_bag);
  const throughParty = normalizeThroughParty(p.through_party);
  const isThrough = throughParty != null;
  const passThroughStatus = isThrough ? normalizePassThroughStatus(p.pass_through_status) : null;
  if (!validateFeed(p.brand, p.feed_type, bagSize)) {
    return res.status(400).json({ error: "Invalid brand/feed type/bag size combination." });
  }
  if (!Number.isFinite(bagsSold) || bagsSold < 1) {
    return res.status(400).json({ error: "Bags sold must be at least 1." });
  }
  if (!Number.isFinite(pricePerBag) || pricePerBag < 0) {
    return res.status(400).json({ error: "Price per bag is required." });
  }
  if (!employeeSaleDateAllowed(req, res, p.date)) return;
  const brandKey = resolveBrandKey(p.brand);
  const item = await getInventoryItem(brandKey, p.feed_type, bagSize);
  if (!item) {
    return res.status(400).json({
      error: "No inventory record for this product. The owner must add it under Feed Inventory first.",
    });
  }
  if (!(await assertEmployeeFeedSalePrices(req, res, "bags", p))) return;
  const buying = Number(item.buying_price);
  const totalAmount = isThrough ? buying * bagsSold : bagsSold * pricePerBag;
  try {
    await adjustInventoryBags({
      brand: p.brand,
      feedType: p.feed_type,
      bagSize,
      deltaBags: -bagsSold,
      recordProfit: !isThrough,
    });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
  const nowIso = new Date().toISOString();
  await run(
    `INSERT INTO sales_bags (date, brand, feed_type, bag_size, bags_sold, price_per_bag, total_amount, through_party, pass_through_status, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      p.date,
      p.brand,
      p.feed_type,
      bagSize,
      bagsSold,
      pricePerBag,
      totalAmount,
      throughParty,
      passThroughStatus,
      req.user.username,
      nowIso,
      nowIso,
    ]
  );
  res.json({ ok: true });
});

app.put("/api/sales/bags/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const p = req.body;
  const bagSize = Number(p.bag_size);
  const bagsSold = Number(p.bags_sold);
  const pricePerBag = Number(p.price_per_bag);
  const throughParty = normalizeThroughParty(p.through_party);
  const isThrough = throughParty != null;
  if (!validateFeed(p.brand, p.feed_type, bagSize)) {
    return res.status(400).json({ error: "Invalid brand/feed type/bag size combination." });
  }
  if (!Number.isFinite(bagsSold) || bagsSold < 1) {
    return res.status(400).json({ error: "Bags sold must be at least 1." });
  }
  if (!Number.isFinite(pricePerBag) || pricePerBag < 0) {
    return res.status(400).json({ error: "Price per bag is required." });
  }
  const idNum = Number(req.params.id);
  const current = await get("SELECT * FROM sales_bags WHERE id = ?", [idNum]);
  if (!current) return res.status(404).json({ error: "Sale not found." });
  const passThroughStatus = isThrough
    ? normalizePassThroughStatus(p.pass_through_status ?? current.pass_through_status)
    : null;
  if (req.user.role === "employee" && current.created_by !== req.user.username) {
    return res.status(403).json({ error: "You can only edit your own bag sales." });
  }
  if (!assertEmployeeSaleEditAllowed(req, res, current, EMPLOYEE_BAG_SALE_EDIT_WINDOW_MS)) return;
  // Allow editing historical records without blocking by current shop day.
  const brandKeyNew = resolveBrandKey(p.brand);
  const itemNew = await getInventoryItem(brandKeyNew, p.feed_type, bagSize);
  if (!itemNew) {
    return res.status(400).json({
      error: "No inventory record for this product. The owner must add it under Feed Inventory first.",
    });
  }
  if (!(await assertEmployeeFeedSalePrices(req, res, "bags", p))) return;
  const buying = Number(itemNew.buying_price);
  const totalAmount = isThrough ? buying * bagsSold : bagsSold * pricePerBag;
  const wasThrough = isThroughPartyBagSaleRow(current);

  try {
    await run("BEGIN TRANSACTION");
    await adjustInventoryBags({
      brand: current.brand,
      feedType: current.feed_type,
      bagSize: current.bag_size,
      deltaBags: Number(current.bags_sold),
      recordProfit: !wasThrough,
    });
    await adjustInventoryBags({
      brand: p.brand,
      feedType: p.feed_type,
      bagSize,
      deltaBags: -bagsSold,
      recordProfit: !isThrough,
    });
    await run(
      `UPDATE sales_bags SET date=?, brand=?, feed_type=?, bag_size=?, bags_sold=?, price_per_bag=?, total_amount=?, through_party=?, pass_through_status=?, updated_at=? WHERE id=?`,
      [
        p.date,
        p.brand,
        p.feed_type,
        bagSize,
        bagsSold,
        pricePerBag,
        totalAmount,
        throughParty,
        passThroughStatus,
        new Date().toISOString(),
        idNum,
      ]
    );
    await run("COMMIT");
  } catch (error) {
    try {
      await run("ROLLBACK");
    } catch (_rollbackErr) {
      // ignore
    }
    return res.status(400).json({ error: error.message || "Could not update sale." });
  }
  res.json({ ok: true });
});

app.put("/api/sales/bags/:id/pass-through-status", auth, allowRoles("owner"), async (req, res) => {
  const idNum = Number(req.params.id);
  if (!Number.isFinite(idNum) || idNum < 1) return res.status(400).json({ error: "Invalid sale id." });
  const current = await get("SELECT id, through_party FROM sales_bags WHERE id = ?", [idNum]);
  if (!current) return res.status(404).json({ error: "Sale not found." });
  if (!normalizeThroughParty(current.through_party)) {
    return res.status(400).json({ error: "Status is only available for pass-through sales." });
  }
  const status = normalizePassThroughStatus(req.body?.status);
  await run("UPDATE sales_bags SET pass_through_status = ?, updated_at = ? WHERE id = ?", [
    status,
    new Date().toISOString(),
    idNum,
  ]);
  res.json({ ok: true });
});

app.put("/api/sales/bags/:id/through-party", auth, allowRoles("owner"), async (req, res) => {
  const idNum = Number(req.params.id);
  if (!Number.isFinite(idNum) || idNum < 1) return res.status(400).json({ error: "Invalid sale id." });
  const current = await get("SELECT * FROM sales_bags WHERE id = ?", [idNum]);
  if (!current) return res.status(404).json({ error: "Sale not found." });
  const throughParty = normalizeThroughParty(req.body?.through_party);
  const isThrough = throughParty != null;
  const wasThrough = isThroughPartyBagSaleRow(current);
  const item = await getInventoryItem(current.brand, current.feed_type, current.bag_size);
  if (!item) {
    return res.status(400).json({
      error: "No inventory record for this product. The owner must add it under Feed Inventory first.",
    });
  }
  const buying = Number(item.buying_price) || 0;
  const margin = Number(item.profit_margin_per_bag) || 0;
  const bagsSold = Number(current.bags_sold) || 0;
  const pricePerBag = Number(current.price_per_bag) || 0;
  const totalAmount = isThrough ? buying * bagsSold : bagsSold * pricePerBag;
  const passThroughStatus = isThrough
    ? normalizePassThroughStatus(current.pass_through_status)
    : null;
  try {
    await run("BEGIN TRANSACTION");
    if (wasThrough !== isThrough) {
      const profitDelta = isThrough ? -(bagsSold * margin) : bagsSold * margin;
      if (profitDelta !== 0) {
        await run(
          `UPDATE inventory
           SET accumulated_profit = accumulated_profit + ?, updated_at = ?
           WHERE id = ?`,
          [profitDelta, new Date().toISOString(), item.id]
        );
      }
    }
    await run(
      "UPDATE sales_bags SET through_party = ?, pass_through_status = ?, total_amount = ?, updated_at = ? WHERE id = ?",
      [throughParty, passThroughStatus, totalAmount, new Date().toISOString(), idNum]
    );
    await run("COMMIT");
  } catch (error) {
    try {
      await run("ROLLBACK");
    } catch (_rollbackErr) {
      // ignore
    }
    return res.status(400).json({ error: error.message || "Could not update sale via." });
  }
  res.json({ ok: true });
});

app.delete("/api/sales/bags/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const idNum = Number(req.params.id);
  const current = await get("SELECT * FROM sales_bags WHERE id = ?", [idNum]);
  if (!current) return res.status(404).json({ error: "Sale not found." });
  if (req.user.role === "employee") {
    if (current.created_by !== req.user.username) {
      return res.status(403).json({ error: "You can only delete your own bag sales." });
    }
    /** No time window for delete (edit/update still uses 4 hours on PUT). */
  }
  try {
    await deleteFeedBagSaleRowById(idNum);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
  res.json({ ok: true });
});

app.get("/api/sales/kg", auth, async (_req, res) => {
  const rows = await all("SELECT * FROM sales_kg ORDER BY id DESC");
  const weightMap = await getRetailWeightKgByKeyMap();
  res.json(enrichSalesKgRowsWithCumulative(rows, weightMap));
});

/** Owner: retail view â€” aggregates from employee â€œSales Per Kgâ€ (kg sold, bags opened, bags completed from kg). */
app.get("/api/retail-feed-summary", auth, allowRoles("owner"), async (_req, res) => {
  try {
    const keyForDayProduct = (dateVal, brandVal, feedVal) => {
      const dateCanon = normalizeInventoryDate(dateVal) || String(dateVal || "").trim();
      return `${dateCanon}|${resolveBrandKey(brandVal)}|${normalizeFeedType(feedVal)}`;
    };
    const rows = await all(
      `SELECT sk.date AS date, sk.brand AS brand, sk.feed_type AS feed_type,
        SUM(sk.kg_sold) AS total_kg_sold,
        SUM(COALESCE(sk.bag_opened, 0)) AS bags_opened
       FROM sales_kg sk
       GROUP BY sk.date, sk.brand, sk.feed_type
       ORDER BY sk.date DESC, sk.brand ASC, sk.feed_type ASC`
    );
    const weightMap = await getRetailWeightKgByKeyMap();
    const detailRows = await all(
      `SELECT sk.id AS id, sk.date AS date, sk.brand AS brand, sk.feed_type AS feed_type,
        sk.kg_sold AS kg_sold, sk.bag_opened AS bag_opened, sk.created_by AS created_by,
        COALESCE(u.role, '') AS user_role
       FROM sales_kg sk
       LEFT JOIN users u ON u.username = sk.created_by
       ORDER BY sk.id DESC`
    );
    const detailEnriched = enrichSalesKgRowsWithCumulative(detailRows, weightMap);
    /** Per calendar day Ã— product: sum of each employee row's daily kg_sold line totals. */
    const employeeAccumSumByDayProduct = new Map();
    const bagsSoldFromKgByDayProduct = new Map();
    for (const dRow of detailEnriched) {
      const ek = keyForDayProduct(dRow.date, dRow.brand, dRow.feed_type);
      const bagsCum = Number(dRow.bags_sold_cumulative) || 0;
      if (bagsCum > (bagsSoldFromKgByDayProduct.get(ek) || 0)) {
        bagsSoldFromKgByDayProduct.set(ek, bagsCum);
      }
      if (String(dRow.user_role || "").trim().toLowerCase() !== "employee") continue;
      const add = Number(dRow.kg_sold) || 0;
      employeeAccumSumByDayProduct.set(ek, (employeeAccumSumByDayProduct.get(ek) || 0) + add);
    }
    const remainingByDayProduct = new Map();
    for (const dRow of detailEnriched) {
      const key = keyForDayProduct(dRow.date, dRow.brand, dRow.feed_type);
      const existing = remainingByDayProduct.get(key);
      const rowId = Number(dRow.id) || 0;
      if (!existing || rowId > existing.id) {
        remainingByDayProduct.set(key, {
          id: rowId,
          remaining: Number(dRow.total_kgs_remaining) || 0,
        });
      }
    }
    const enriched = rows.map((r) => {
      const bk = resolveBrandKey(r.brand);
      const bagSize = effectiveKgPerOpenedBagForDisplay(weightMap, bk, r.feed_type);
      const totalKg = Number(r.total_kg_sold) || 0;
      const hadOpenedBag = (Number(r.bags_opened) || 0) > 0 || totalKg > 0;
      const key = keyForDayProduct(r.date, r.brand, r.feed_type);
      const remaining = Number(remainingByDayProduct.get(key)?.remaining || 0);
      return {
        date: r.date,
        brand: r.brand,
        feed_type: r.feed_type,
        bag_size: bagSize,
        total_kg_sold: totalKg,
        remaining_kg: remaining,
        employee_kg_sold: Number(employeeAccumSumByDayProduct.get(key)) || 0,
        // Display as a simple flag: once any bag is open for that day/product, show 1.
        bags_opened: hadOpenedBag ? 1 : 0,
        bags_sold_from_kg: bagsSoldFromKgByDayProduct.get(key) ?? bagsFromTotalKg(totalKg, bagSize),
      };
    });
    res.json(enriched);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not load retail summary." });
  }
});

/** Cumulative retail kg profit (all dates). Legacy path kept for older clients. */
app.get("/api/retail/cumulative-kg-profit", auth, allowRoles("owner"), async (_req, res) => {
  try {
    const data = await computeCumulativeRetailKgProfit();
    res.json(data);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not compute cumulative retail kg profit." });
  }
});

app.get("/api/retail/today-kg-profit", auth, allowRoles("owner"), async (_req, res) => {
  try {
    const data = await computeCumulativeRetailKgProfit();
    res.json(data);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not compute retail kg profit." });
  }
});

app.get("/api/retail-feed-pricing", auth, async (req, res) => {
  const rows = await all("SELECT * FROM retail_feed_pricing ORDER BY id DESC");
  if (req.user.role !== "owner") {
    res.json(
      rows.map((r) => ({
        id: r.id,
        brand: r.brand,
        feed_type: r.feed_type,
        bag_size: r.bag_size,
        price_per_kg: r.price_per_kg,
        weight_kg: r.weight_kg,
      }))
    );
  } else {
    res.json(rows);
  }
});

app.post("/api/retail-feed-pricing", auth, allowRoles("owner"), async (req, res) => {
  const p = req.body;
  const brandKey = resolveBrandKey(p.brand);
  const items = catalogForActiveTenant()[brandKey];
  if (!items) return res.status(400).json({ error: "Invalid brand." });
  const canonFeed =
    items.find((i) => normalizeFeedType(i.type) === normalizeFeedType(p.feed_type))?.type || p.feed_type;
  const bagSize = catalogBagSizeForFeed(brandKey, canonFeed);
  if (!validateFeed(p.brand, canonFeed, bagSize)) {
    return res.status(400).json({ error: "Invalid brand/feed type combination." });
  }
  const price = roundMoney(p.price_per_kg);
  const margin = roundMoney(p.profit_margin_per_kg);
  if (!Number.isFinite(price) || price < 0) return res.status(400).json({ error: "Invalid price per kg." });
  if (!Number.isFinite(margin)) return res.status(400).json({ error: "Invalid profit margin per kg." });
  let weightKg = null;
  if (p.weight_kg !== undefined && p.weight_kg !== null && String(p.weight_kg).trim() !== "") {
    const w = roundMoney(p.weight_kg);
    if (!Number.isFinite(w) || w < 0) return res.status(400).json({ error: "Invalid weight (kg)." });
    weightKg = w > 0 ? w : null;
  }
  const existing = await get("SELECT id FROM retail_feed_pricing WHERE brand = ? AND feed_type = ?", [
    brandKey,
    canonFeed,
  ]);
  if (existing) {
    return res.status(400).json({ error: "A retail price already exists for this product. Edit the row instead." });
  }
  const now = new Date().toISOString();
  await run(
    `INSERT INTO retail_feed_pricing (brand, feed_type, bag_size, price_per_kg, profit_margin_per_kg, weight_kg, accumulated_profit, created_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [brandKey, canonFeed, bagSize, price, margin, weightKg, req.user.username, now]
  );
  res.json({ ok: true });
});

app.put("/api/retail-feed-pricing/:id", auth, allowRoles("owner"), async (req, res) => {
  const p = req.body;
  const id = Number(req.params.id);
  const row = await get("SELECT * FROM retail_feed_pricing WHERE id = ?", [id]);
  if (!row) return res.status(404).json({ error: "Record not found." });
  const brandKey = resolveBrandKey(p.brand);
  const items = catalogForActiveTenant()[brandKey];
  if (!items) return res.status(400).json({ error: "Invalid brand." });
  const canonFeed =
    items.find((i) => normalizeFeedType(i.type) === normalizeFeedType(p.feed_type))?.type || p.feed_type;
  const bagSize = catalogBagSizeForFeed(brandKey, canonFeed);
  if (!validateFeed(p.brand, canonFeed, bagSize)) {
    return res.status(400).json({ error: "Invalid brand/feed type combination." });
  }
  const price = Number(p.price_per_kg);
  const margin = Number(p.profit_margin_per_kg);
  if (!Number.isFinite(price) || price < 0) return res.status(400).json({ error: "Invalid price per kg." });
  if (!Number.isFinite(margin)) return res.status(400).json({ error: "Invalid profit margin per kg." });
  let weightKg = null;
  if (p.weight_kg !== undefined && p.weight_kg !== null && String(p.weight_kg).trim() !== "") {
    const w = Number(p.weight_kg);
    if (!Number.isFinite(w) || w < 0) return res.status(400).json({ error: "Invalid weight (kg)." });
    weightKg = w > 0 ? w : null;
  }
  const now = new Date().toISOString();
  await run(
    `UPDATE retail_feed_pricing SET brand=?, feed_type=?, bag_size=?, price_per_kg=?, profit_margin_per_kg=?, weight_kg=?, updated_at=? WHERE id=?`,
    [brandKey, canonFeed, bagSize, price, margin, weightKg, now, id]
  );
  res.json({ ok: true });
});

app.delete("/api/retail-feed-pricing/:id", auth, allowRoles("owner"), async (req, res) => {
  const result = await run("DELETE FROM retail_feed_pricing WHERE id = ?", [Number(req.params.id)]);
  if (result.changes === 0) return res.status(404).json({ error: "Record not found." });
  res.json({ ok: true });
});

app.post("/api/sales/kg", auth, allowRoles("owner", "employee"), async (req, res) => {
  const p = req.body;
  const throughParty = normalizeThroughParty(p.through_party);
  const brandKey = resolveBrandKey(p.brand);
  const kgSold = roundMoney(p.kg_sold);
  const pricePerKg = roundMoney(p.price_per_kg);
  const bagOpened = Math.max(0, Math.floor(Number(p.bag_opened ?? 0)));
  const items = catalogForActiveTenant()[brandKey];
  if (!items || !items.some((i) => normalizeFeedType(i.type) === normalizeFeedType(p.feed_type))) {
    return res.status(400).json({ error: "Invalid brand/feed type combination." });
  }
  if (!Number.isFinite(kgSold) || kgSold <= 0) {
    return res.status(400).json({ error: "Kg sold must be greater than zero." });
  }
  if (!Number.isFinite(pricePerKg) || pricePerKg < 0) {
    return res.status(400).json({ error: "Invalid price per kg." });
  }
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  if (!employeeSaleDateAllowed(req, res, p.date)) return;
  if (!(await assertEmployeeFeedSalePrices(req, res, "kg", p))) return;
  const defaultBagSize = catalogBagSizeForFeed(brandKey, p.feed_type);
  const isThrough = throughParty != null;
  const nowIso = new Date().toISOString();
  const weightMapForKg = await getRetailWeightKgByKeyMap();
  const effBagSizeKg = effectiveKgPerOpenedBagForDisplay(weightMapForKg, brandKey, p.feed_type);

  let allSkBrand = [];
  let wmCoerce = weightMapForKg;
  if (req.user.role === "employee") {
    allSkBrand = await all("SELECT * FROM sales_kg WHERE brand = ?", [brandKey]);
  }

  /** Employees: kg_sold in the request is only this sale’s kg; merge into the same day’s row for this product. */
  if (req.user.role === "employee") {
    const existing = await getEmployeeConsolidatedSalesKgRow(dateCanon, brandKey, p.feed_type, req.user.username);
    if (existing) {
      const addKg = kgSold;
      if (!Number.isFinite(addKg) || addKg <= 0) {
        return res.status(400).json({ error: "Kg sold for this add-on must be greater than zero." });
      }
      if (!salePriceMatchesInventory(Number(existing.price_per_kg), pricePerKg)) {
        return res.status(400).json({
          error: "Price per kg must match the existing line for this product today. Refresh and try again.",
        });
      }
      const allSkForCarryMerge = await all("SELECT * FROM sales_kg");
      const carriedBefore = remainingKgCarryoverBeforeSaleDateWithMap(
        dateCanon,
        brandKey,
        p.feed_type,
        allSkForCarryMerge,
        wmCoerce,
        { crossBrand: false, sameStaffOnly: true, createdBy: existing.created_by }
      );
      const remainingNow = currentSalesKgRemainingForStaff(
        dateCanon,
        brandKey,
        p.feed_type,
        existing.created_by,
        allSkForCarryMerge,
        wmCoerce
      );
      const saleFitsInRemaining = addKg <= remainingNow + 1e-6;
      let incrementBag = bagOpened;
      if (incrementBag > 0 && (saleFitsInRemaining || remainingNow > 1e-6)) {
        incrementBag = 0;
      } else if (incrementBag > 0) {
        const effBagSz = effectiveKgPerOpenedBagForDisplay(wmCoerce, brandKey, p.feed_type);
        const openedTodayTotal = await sumBagOpenedTodayForProduct(brandKey, p.feed_type, dateCanon, null);
        const kgSoldToday = await sumKgSoldForSalesKgLine(dateCanon, brandKey, p.feed_type, null);
        const pool = carriedBefore + (openedTodayTotal * effBagSz) - kgSoldToday;
        if (pool > 1e-6) incrementBag = 0;
      }
      let baseBagOpened = Number(existing.bag_opened || 0);
      if ((carriedBefore > 1e-6 || remainingNow > 1e-6) && baseBagOpened > 0) baseBagOpened = 0;

      const newKgSold = Number(existing.kg_sold) + addKg;
      let newBagOpened = baseBagOpened + incrementBag;
      const effBagSzMerge = effectiveKgPerOpenedBagForDisplay(wmCoerce, brandKey, p.feed_type);
      const productRowsBefore = await getSalesKgRowsForProduct(brandKey, p.feed_type);
      if (!saleFitsInRemaining) {
        const sortedBeforeMerge = sortSalesKgRowsChronological(productRowsBefore);
        const poolBeforeMergeRow = poolBeforeSalesKgRow(sortedBeforeMerge, existing.id, effBagSzMerge);
        const minOpensMerge = requiredBagOpenedOnRow(poolBeforeMergeRow, effBagSzMerge, newKgSold);
        newBagOpened = Math.max(newBagOpened, minOpensMerge);
      } else {
        // Keep existing opens — finishing remaining kg must not demand another bag from stock.
        newBagOpened = Math.max(0, Math.floor(Number(existing.bag_opened || 0)));
      }
      const productRowsAfter = productRowsBefore.map((r) =>
        Number(r.id) === Number(existing.id)
          ? { ...r, kg_sold: newKgSold, bag_opened: newBagOpened }
          : r
      );
      const allSkForMetrics = await all("SELECT * FROM sales_kg");
      const mergeMetrics = enrichSalesKgPoolMetrics(
        sortSalesKgRowsChronological(
          productRowsAfter.filter((r) => String(r.created_by ?? "").trim() === String(existing.created_by ?? "").trim())
        ),
        effBagSzMerge,
        { allKgRows: allSkForMetrics, weightMap: wmCoerce }
      );
      const rowMetrics = mergeMetrics.get(Number(existing.id));
      let invDelta = 0;
      if (!saleFitsInRemaining) {
        const consumedBefore = totalBagsOpenedFromKgSalesChronological(productRowsBefore, weightMapForKg);
        const consumedAfter = totalBagsOpenedFromKgSalesChronological(productRowsAfter, weightMapForKg);
        invDelta = consumedAfter - consumedBefore;
      }
      if (invDelta !== 0) {
        try {
          await adjustInventoryBags({
            brand: brandKey,
            feedType: p.feed_type,
            bagSize: defaultBagSize,
            deltaBags: -invDelta,
            recordProfit: !isThrough,
          });
        } catch (error) {
          return res.status(400).json({ error: error.message });
        }
      }
      const rf = await getRetailFeedLine(brandKey, p.feed_type);
      const retailMarginSnap =
        existing.retail_margin_per_kg != null && String(existing.retail_margin_per_kg) !== ""
          ? Number(existing.retail_margin_per_kg)
          : rf
            ? Number(rf.profit_margin_per_kg) || 0
            : null;
      if (retailMarginSnap != null && Number(retailMarginSnap) !== 0) {
        await adjustRetailAccumulatedProfit(brandKey, p.feed_type, addKg * retailMarginSnap);
      }
      const bagsSoldCol = rowMetrics?.bags_sold_row_delta ?? 0;
      const totalAmount = newKgSold * Number(existing.price_per_kg);
      await run(
        `UPDATE sales_kg SET bags_sold=?, kg_sold=?, total_amount=?, bag_opened=?, retail_margin_per_kg=?, through_party=?, updated_at=? WHERE id=?`,
        [bagsSoldCol, newKgSold, totalAmount, newBagOpened, retailMarginSnap, throughParty, nowIso, existing.id]
      );
      return res.json({ ok: true, merged: true });
    }
  }

  let insertBagOpened = bagOpened;
  const creatorForPool =
    req.user.role === "employee" ? req.user.username : p.created_by || req.user.username;
  const allSkForCarryInsert = await all("SELECT * FROM sales_kg");
  const poolBeforeInsert = currentSalesKgRemainingForStaff(
    dateCanon,
    brandKey,
    p.feed_type,
    creatorForPool,
    allSkForCarryInsert,
    weightMapForKg
  );
  const saleFitsInRemainingInsert = kgSold <= poolBeforeInsert + 1e-6;
  if (saleFitsInRemainingInsert) {
    insertBagOpened = 0;
  } else if (insertBagOpened > 0 && poolBeforeInsert > 1e-6) {
    insertBagOpened = 0;
  }

  const productRowsBeforeInsert = await getSalesKgRowsForProduct(brandKey, p.feed_type);
  if (!saleFitsInRemainingInsert) {
    const minOpensInsert = requiredBagOpenedOnRow(poolBeforeInsert, effBagSizeKg, kgSold);
    insertBagOpened = Math.max(insertBagOpened, minOpensInsert);
  }

  const totalAmount = kgSold * pricePerKg;
  const simulatedInsertRow = {
    id: Number.MAX_SAFE_INTEGER,
    date: dateCanon,
    brand: brandKey,
    feed_type: p.feed_type,
    kg_sold: kgSold,
    bag_opened: insertBagOpened,
    created_by: req.user.username,
  };
  const insertSorted = sortSalesKgRowsChronological([...productRowsBeforeInsert, simulatedInsertRow]);
  const insertMetrics = enrichSalesKgPoolMetrics(
    insertSorted.filter(
      (r) =>
        Number(r.id) === Number.MAX_SAFE_INTEGER ||
        String(r.created_by ?? "").trim() === String(req.user.username).trim()
    ),
    effBagSizeKg,
    { allKgRows: allSkForCarryInsert, weightMap: weightMapForKg }
  );
  const incrementalBags = insertMetrics.get(Number.MAX_SAFE_INTEGER)?.bags_sold_row_delta ?? 0;
  let invDeltaInsert = 0;
  if (!saleFitsInRemainingInsert) {
    const consumedBeforeInsert = totalBagsOpenedFromKgSalesChronological(
      productRowsBeforeInsert,
      weightMapForKg
    );
    const consumedAfterInsert = totalBagsOpenedFromKgSalesChronological(
      [...productRowsBeforeInsert, simulatedInsertRow],
      weightMapForKg
    );
    invDeltaInsert = consumedAfterInsert - consumedBeforeInsert;
  }
  if (invDeltaInsert !== 0) {
    try {
      await adjustInventoryBags({
        brand: brandKey,
        feedType: p.feed_type,
        bagSize: defaultBagSize,
        deltaBags: -invDeltaInsert,
        recordProfit: !isThrough,
      });
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  }
  const rf = await getRetailFeedLine(brandKey, p.feed_type);
  let retailMarginSnap = null;
  if (rf) {
    retailMarginSnap = Number(rf.profit_margin_per_kg) || 0;
    await adjustRetailAccumulatedProfit(brandKey, p.feed_type, kgSold * retailMarginSnap);
  }
  await run(
    `INSERT INTO sales_kg (date, brand, feed_type, bags_sold, kg_sold, price_per_kg, total_amount, bag_opened, retail_margin_per_kg, through_party, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      dateCanon,
      brandKey,
      p.feed_type,
      incrementalBags,
      kgSold,
      pricePerKg,
      totalAmount,
      insertBagOpened,
      retailMarginSnap,
      throughParty,
      req.user.username,
      nowIso,
      nowIso,
    ]
  );
  res.json({ ok: true });
});

app.put("/api/sales/kg/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const p = req.body;
  const throughParty = normalizeThroughParty(p.through_party);
  const brandKey = resolveBrandKey(p.brand);
  const kgSold = roundMoney(p.kg_sold);
  const pricePerKg = roundMoney(p.price_per_kg);
  const bagOpened = Math.max(0, Math.floor(Number(p.bag_opened ?? 0)));
  const items = catalogForActiveTenant()[brandKey];
  if (!items || !items.some((i) => normalizeFeedType(i.type) === normalizeFeedType(p.feed_type))) {
    return res.status(400).json({ error: "Invalid brand/feed type combination." });
  }
  if (!Number.isFinite(kgSold) || kgSold <= 0) {
    return res.status(400).json({ error: "Kg sold must be greater than zero." });
  }
  if (!Number.isFinite(pricePerKg) || pricePerKg < 0) {
    return res.status(400).json({ error: "Invalid price per kg." });
  }
  const dateCanon = normalizeInventoryDate(p.date);
  if (!dateCanon) return res.status(400).json({ error: "Invalid date. Use DD/MM/YYYY." });
  const totalAmount = roundMoney(kgSold * pricePerKg);
  const current = await get("SELECT * FROM sales_kg WHERE id = ?", [Number(req.params.id)]);
  if (!current) return res.status(404).json({ error: "Sale not found." });
  if (!assertEmployeeSaleEditAllowed(req, res, current)) return;
  // Allow editing historical records without blocking by current shop day.
  if (!(await assertEmployeeFeedSalePrices(req, res, "kg", p))) return;
  const defaultBagSize = catalogBagSizeForFeed(brandKey, p.feed_type);
  const currentBrandKey = resolveBrandKey(current.brand);
  const currentBagSize = catalogBagSizeForFeed(currentBrandKey, current.feed_type);
  const isThrough = throughParty != null;
  const idNum = Number(req.params.id);
  const dateCanonCurrent = normalizeInventoryDate(current.date) || String(current.date || "").trim();
  const weightMapPut = await getRetailWeightKgByKeyMap();
  const effBagSizePut = effectiveKgPerOpenedBagForDisplay(weightMapPut, brandKey, p.feed_type);

  let effectiveBagOpenedPut = bagOpened;
  if (req.user.role === "employee") {
    const allSkBrandPut = await all("SELECT * FROM sales_kg WHERE brand = ?", [brandKey]);
    const wmPut = await getRetailWeightKgByKeyMap();
    const carriedPut = remainingKgCarryoverBeforeSaleDateWithMap(
      dateCanon,
      brandKey,
      p.feed_type,
      allSkBrandPut,
      wmPut
    );
    if (effectiveBagOpenedPut > 0) {
      const effBagSz = effectiveKgPerOpenedBagForDisplay(wmPut, brandKey, p.feed_type);
      const openedOthersPut = await sumBagOpenedTodayForProduct(brandKey, p.feed_type, dateCanon, idNum);
      const kgSoldOthersPut = await sumKgSoldForSalesKgLine(dateCanon, brandKey, p.feed_type, idNum);
      const pool = carriedPut + (openedOthersPut * effBagSz) - kgSoldOthersPut;
      if (pool > 1e-6) effectiveBagOpenedPut = 0;
    }
  }

  const sameItem =
    dateCanonCurrent === dateCanon &&
    currentBrandKey === brandKey &&
    normalizeFeedType(current.feed_type) === normalizeFeedType(p.feed_type);

  const productKeysForPut = sameItem
    ? [{ brandKey, feedType: p.feed_type, catalogBagSize: defaultBagSize }]
    : [
        { brandKey: currentBrandKey, feedType: current.feed_type, catalogBagSize: currentBagSize },
        { brandKey, feedType: p.feed_type, catalogBagSize: defaultBagSize },
      ];

  const rfNew = await getRetailFeedLine(brandKey, p.feed_type);
  const newRetailSnap = rfNew ? Number(rfNew.profit_margin_per_kg) || 0 : null;
  if (current.retail_margin_per_kg != null && Number(current.retail_margin_per_kg) !== 0) {
    await adjustRetailAccumulatedProfit(
      currentBrandKey,
      current.feed_type,
      -Number(current.kg_sold) * Number(current.retail_margin_per_kg)
    );
  }
  if (newRetailSnap != null) {
    await adjustRetailAccumulatedProfit(brandKey, p.feed_type, kgSold * newRetailSnap);
  }

  if (sameItem) {
    const rowsPut = await getSalesKgRowsForProduct(brandKey, p.feed_type);
    const sortedPut = sortSalesKgRowsChronological(rowsPut);
    const poolBeforePut = poolBeforeSalesKgRow(sortedPut, idNum, effBagSizePut);
    effectiveBagOpenedPut = Math.max(
      effectiveBagOpenedPut,
      requiredBagOpenedOnRow(poolBeforePut, effBagSizePut, kgSold)
    );
  }

  const rowsForPutMetrics = await getSalesKgRowsForProduct(brandKey, p.feed_type);
  const rowsAfterPutSim = rowsForPutMetrics
    .filter((r) => Number(r.id) !== idNum)
    .concat([
      {
        ...(rowsForPutMetrics.find((r) => Number(r.id) === idNum) || {}),
        id: idNum,
        date: dateCanon,
        brand: brandKey,
        feed_type: p.feed_type,
        kg_sold: kgSold,
        bag_opened: effectiveBagOpenedPut,
      },
    ]);
  const putMetrics = enrichSalesKgPoolMetrics(
    sortSalesKgRowsChronological(rowsAfterPutSim),
    effBagSizePut
  );
  const incrementalStored = putMetrics.get(idNum)?.bags_sold_row_delta ?? 0;

  try {
    for (const prod of productKeysForPut) {
      const key = `${prod.brandKey}|${normalizeFeedType(prod.feedType)}`;
      const rowsBefore = await getSalesKgRowsForProduct(prod.brandKey, prod.feedType);
      const before = totalBagsOpenedFromKgSalesChronological(rowsBefore, weightMapPut);
      let rowsAfter;
      if (sameItem && prod.brandKey === brandKey && normalizeFeedType(prod.feedType) === normalizeFeedType(p.feed_type)) {
        rowsAfter = rowsBefore.map((r) =>
          Number(r.id) === idNum
            ? {
                ...r,
                date: dateCanon,
                brand: brandKey,
                feed_type: p.feed_type,
                kg_sold: kgSold,
                bag_opened: effectiveBagOpenedPut,
              }
            : r
        );
      } else if (
        !sameItem &&
        prod.brandKey === currentBrandKey &&
        normalizeFeedType(prod.feedType) === normalizeFeedType(current.feed_type)
      ) {
        rowsAfter = rowsBefore.filter((r) => Number(r.id) !== idNum);
      } else if (
        !sameItem &&
        prod.brandKey === brandKey &&
        normalizeFeedType(prod.feedType) === normalizeFeedType(p.feed_type)
      ) {
        rowsAfter = [
          ...rowsBefore,
          {
            id: idNum,
            date: dateCanon,
            brand: brandKey,
            feed_type: p.feed_type,
            kg_sold: kgSold,
            bag_opened: effectiveBagOpenedPut,
          },
        ];
      } else {
        continue;
      }
      const after = totalBagsOpenedFromKgSalesChronological(rowsAfter, weightMapPut);
      const invDelta = after - before;
      if (invDelta === 0) continue;
      await adjustInventoryBags({
        brand: prod.brandKey,
        feedType: prod.feedType,
        bagSize: prod.catalogBagSize,
        deltaBags: -invDelta,
        recordProfit: !isThrough,
      });
    }
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }

  await run(
    `UPDATE sales_kg SET date=?, brand=?, feed_type=?, bags_sold=?, kg_sold=?, price_per_kg=?, total_amount=?, bag_opened=?, retail_margin_per_kg=?, through_party=?, updated_at=? WHERE id=?`,
    [
      dateCanon,
      brandKey,
      p.feed_type,
      incrementalStored,
      kgSold,
      pricePerKg,
      totalAmount,
      effectiveBagOpenedPut,
      newRetailSnap,
      throughParty,
      new Date().toISOString(),
      idNum,
    ]
  );
  res.json({ ok: true });
});

app.post("/api/admin/sales/kg/reassign-brand", auth, allowRoles("owner"), async (req, res) => {
  const idNum = Number(req.body?.id);
  const toBrand = req.body?.brand;
  if (!Number.isFinite(idNum) || idNum < 1) {
    return res.status(400).json({ error: "Valid sale id is required." });
  }
  if (!toBrand || !String(toBrand).trim()) {
    return res.status(400).json({ error: "Target brand is required." });
  }
  try {
    await run("BEGIN TRANSACTION");
    const result = await reassignSalesKgRowBrand(idNum, toBrand, {
      feedType: req.body?.feed_type,
    });
    await run("COMMIT");
    res.json(result);
  } catch (err) {
    try {
      await run("ROLLBACK");
    } catch (_e) {
      // ignore
    }
    return res.status(400).json({ error: err.message || "Could not reassign brand." });
  }
});

app.delete("/api/sales/kg/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const current = await get("SELECT * FROM sales_kg WHERE id = ?", [Number(req.params.id)]);
  if (!current) return res.status(404).json({ error: "Sale not found." });
  if (req.user.role === "employee") {
    if (current.created_by !== req.user.username) {
      return res.status(403).json({ error: "You can only delete your own kg sales." });
    }
    if (!assertEmployeeSaleEditAllowed(req, res, current, EMPLOYEE_KG_SALE_DELETE_WINDOW_MS)) return;
  }
  const currentBrandKey = resolveBrandKey(current.brand);
  const defaultBagSize = catalogBagSizeForFeed(currentBrandKey, current.feed_type);
  const isThroughDelete = normalizeThroughParty(current.through_party) != null;
  const idNum = Number(req.params.id);
  try {
    const weightMapDel = await getRetailWeightKgByKeyMap();
    const rowsBeforeDelete = await getSalesKgRowsForProduct(currentBrandKey, current.feed_type);
    const beforeDelete = totalBagsOpenedFromKgSalesChronological(rowsBeforeDelete, weightMapDel);
    const rowsAfterDelete = rowsBeforeDelete.filter((r) => Number(r.id) !== idNum);
    const afterDelete = totalBagsOpenedFromKgSalesChronological(rowsAfterDelete, weightMapDel);
    const invDeltaDelete = afterDelete - beforeDelete;
    if (invDeltaDelete !== 0) {
      await adjustInventoryBags({
        brand: current.brand,
        feedType: current.feed_type,
        bagSize: defaultBagSize,
        deltaBags: -invDeltaDelete,
        recordProfit: !isThroughDelete,
      });
    }
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
  if (current.retail_margin_per_kg != null && Number(current.retail_margin_per_kg) !== 0) {
    await adjustRetailAccumulatedProfit(
      currentBrandKey,
      current.feed_type,
      -Number(current.kg_sold) * Number(current.retail_margin_per_kg)
    );
  }
  await run("DELETE FROM sales_kg WHERE id = ?", [idNum]);
  res.json({ ok: true });
});

app.get("/api/chicken-breeds", auth, async (req, res) => {
  try {
    await ensureChickenBreedsSeeded();
    const rows = await all("SELECT * FROM chicken_breeds ORDER BY breed ASC");
    if (req.user.role === "employee") {
      return res.json(rows.map((r) => ({ breed: r.breed, selling_price: r.selling_price })));
    }
    res.json(rows);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not load chicken breeds." });
  }
});

app.post("/api/chicken-breeds", auth, allowRoles("owner"), async (req, res) => {
  try {
    await ensureChickenBreedsSeeded();
    const breed = sanitizeChickenBreedName(req.body.breed);
    if (!breed) return res.status(400).json({ error: "Enter a valid breed name (1–80 characters)." });
    const dup = await get("SELECT breed FROM chicken_breeds WHERE LOWER(breed) = LOWER(?)", [breed]);
    if (dup) return res.status(400).json({ error: "That breed already exists." });
    const buyingRaw = req.body.buying_price;
    const sellingRaw = req.body.selling_price;
    const buying = buyingRaw == null || buyingRaw === "" ? 0 : Number(buyingRaw);
    const selling = sellingRaw == null || sellingRaw === "" ? 0 : Number(sellingRaw);
    if (!Number.isFinite(buying) || buying < 0) {
      return res.status(400).json({ error: "Buying price must be zero or greater." });
    }
    if (!Number.isFinite(selling) || selling < 0) {
      return res.status(400).json({ error: "Selling price must be zero or greater." });
    }
    const margin = selling - buying;
    const now = new Date().toISOString();
    await run(
      `INSERT INTO chicken_breeds (breed, buying_price, selling_price, profit_margin_per_chick, accumulated_profit, updated_at)
       VALUES (?, ?, ?, ?, 0, ?)`,
      [breed, buying, selling, margin, now]
    );
    const row = await get("SELECT * FROM chicken_breeds WHERE breed = ?", [breed]);
    res.json(row);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not add breed." });
  }
});

app.put("/api/chicken-breeds", auth, allowRoles("owner"), async (req, res) => {
  const breed = await resolveChickenBreed(req.body.breed);
  if (!breed) return res.status(400).json({ error: "Invalid breed." });
  const buying = Number(req.body.buying_price);
  const selling = Number(req.body.selling_price);
  const marginRaw = req.body.profit_margin_per_chick;
  if (!Number.isFinite(buying) || buying < 0) {
    return res.status(400).json({ error: "Buying price must be zero or greater." });
  }
  if (!Number.isFinite(selling) || selling < 0) {
    return res.status(400).json({ error: "Selling price must be zero or greater." });
  }
  const margin =
    marginRaw == null || marginRaw === "" ? selling - buying : Number(req.body.profit_margin_per_chick);
  if (!Number.isFinite(margin)) {
    return res.status(400).json({ error: "Profit margin per chick is required." });
  }
  const now = new Date().toISOString();
  const result = await run(
    `UPDATE chicken_breeds SET buying_price = ?, selling_price = ?, profit_margin_per_chick = ?, updated_at = ? WHERE breed = ?`,
    [buying, selling, margin, now, breed]
  );
  if (result.changes === 0) return res.status(404).json({ error: "Breed not found." });
  res.json({ ok: true });
});

app.get("/api/chicken-sales/profit-summary", auth, allowRoles("owner"), async (_req, res) => {
  try {
    const data = await computeChickenProfitSummary(null);
    res.json(data);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not compute chicken profit summary." });
  }
});

app.get("/api/chicken-sales", auth, async (req, res) => {
  if (req.user.role === "employee") {
    const rows = await all(
      `SELECT cs.*, u.role AS creator_role
       FROM chicken_sales cs
       INNER JOIN users u ON u.username = cs.created_by AND u.role = 'employee'
       ORDER BY cs.id DESC`
    );
    return res.json(
      rows.map((r) => ({
        ...r,
        creator_role: r.creator_role || "employee",
      }))
    );
  }
  /** Owner: full list â€” your inventory lines plus staff chick sales (so Profit (sale) can show staff margin). */
  const rows = await all(
    `SELECT cs.*, u.role AS creator_role
     FROM chicken_sales cs
     INNER JOIN users u ON u.username = cs.created_by
     ORDER BY cs.id DESC`
  );
  res.json(
    rows.map((r) => ({
      ...r,
      creator_role: r.creator_role || "owner",
    }))
  );
});

/** Wipe all chick inventory + staff sale lines and reset per-breed accumulated chick profit (owner only). */
app.post("/api/chicken-sales/clear-all", auth, allowRoles("owner"), async (_req, res) => {
  try {
    await run("DELETE FROM chicken_sales");
    await run("UPDATE chicken_breeds SET accumulated_profit = 0");
    res.json({ ok: true });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not clear chicken sales." });
  }
});

app.post("/api/chicken-sales", auth, allowRoles("owner", "employee"), async (req, res) => {
  const p = req.body;
  const throughParty = normalizeThroughParty(p.through_party);
  const isThrough = throughParty != null;
  const passThroughStatus = isThrough ? normalizePassThroughStatus(p.pass_through_status) : null;
  const breed = await resolveChickenBreed(p.breed);
  if (!breed) return res.status(400).json({ error: "Select a valid breed." });
  const qty = Number(p.quantity_birds);
  const unitPrice = Number(p.unit_price);
  const weightKg = p.weight_kg === "" || p.weight_kg == null ? null : Number(p.weight_kg);
  const totalAmount = qty * unitPrice;
  const description = String(p.description || "").trim();
  if (!Number.isFinite(qty) || qty < 50) {
    return res.status(400).json({ error: "Quantity must be at least 50 chicks." });
  }
  if (!Number.isFinite(unitPrice) || unitPrice < 0) {
    return res.status(400).json({ error: "Price per chick is required." });
  }
  if (!employeeSaleDateAllowed(req, res, p.date)) return;
  if (!(await assertEmployeeChickenSalePrice(req, res, breed, unitPrice))) return;
  const marginSnap = await resolveChickenSaleMarginSnap(req, res, breed, unitPrice, p);
  if (marginSnap == null) return;
  const feedBundle = await resolveEmployeeChickenFeedBundle(req, res, p, null);
  if (feedBundle == null) return;
  const feedBundle2 = await resolveEmployeeChickenFeedBundle2(req, res, p, null);
  if (feedBundle2 == null) return;
  const cust = normalizeChickenCustomerPayment(p, totalAmount, req.user.role);
  const recordsProfit = req.user.role === "employee";
  const marginSnapStored = recordsProfit ? marginSnap : 0;
  const nowIso = new Date().toISOString();
  try {
    await run("BEGIN");
    if (recordsProfit) {
      await applyChickenSaleFeedInventoryEffect(
        {
          created_by: req.user.username,
          feed_brand: feedBundle.feed_brand,
          feed_type: feedBundle.feed_type,
          feed_bag_qty: feedBundle.feed_bag_qty,
          feed_brand2: feedBundle2.feed_brand2,
          feed_type2: feedBundle2.feed_type2,
          feed_bag_qty2: feedBundle2.feed_bag_qty2,
        },
        { skipRoleCheck: true }
      );
    }
    if (recordsProfit && chickenStaffSalePaymentIsCleared({ payment_status: cust.payment_status })) {
      await adjustChickenBreedAccumulatedProfit(breed, qty * marginSnap);
    }
    await run(
      `INSERT INTO chicken_sales (date, description, quantity_birds, weight_kg, unit_price, total_amount, breed, margin_snap, customer_name, customer_phone, money_paid, payment_status, delivery_status, through_party, pass_through_status, feed_brand, feed_type, feed_bag_qty, feed_line_total, feed_brand2, feed_type2, feed_bag_qty2, feed_line_total2, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        p.date,
        description,
        qty,
        weightKg,
        unitPrice,
        totalAmount,
        breed,
        marginSnapStored,
        cust.customer_name,
        cust.customer_phone,
        cust.money_paid,
        cust.payment_status,
        cust.delivery_status,
        throughParty,
        passThroughStatus,
        feedBundle.feed_brand,
        feedBundle.feed_type,
        feedBundle.feed_bag_qty,
        feedBundle.feed_line_total,
        feedBundle2.feed_brand2,
        feedBundle2.feed_type2,
        feedBundle2.feed_bag_qty2,
        feedBundle2.feed_line_total2,
        req.user.username,
        nowIso,
        nowIso,
      ]
    );
    await syncChickenBreedPricesFromOwnerSale(req, breed, p, marginSnap);
    await run("COMMIT");
    res.json({ ok: true });
  } catch (err) {
    await run("ROLLBACK").catch(() => {});
    if (isChickenFeedInventoryStockError(err)) {
      return res.status(400).json({ error: err.message || "Insufficient feed inventory for this chicken sale." });
    }
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not save chicken sale." });
  }
});

app.put("/api/chicken-sales/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const p = req.body;
  const throughParty = normalizeThroughParty(p.through_party);
  const isThrough = throughParty != null;
  const breed = await resolveChickenBreed(p.breed);
  if (!breed) return res.status(400).json({ error: "Select a valid breed." });
  const qty = Number(p.quantity_birds);
  const unitPrice = Number(p.unit_price);
  const weightKg = p.weight_kg === "" || p.weight_kg == null ? null : Number(p.weight_kg);
  const totalAmount = qty * unitPrice;
  const description = String(p.description || "").trim();
  if (!Number.isFinite(qty) || qty < 50) {
    return res.status(400).json({ error: "Quantity must be at least 50 chicks." });
  }
  if (!Number.isFinite(unitPrice) || unitPrice < 0) {
    return res.status(400).json({ error: "Price per chick is required." });
  }
  const currentCh = await get("SELECT * FROM chicken_sales WHERE id = ?", [Number(req.params.id)]);
  if (!currentCh) return res.status(404).json({ error: "Sale not found." });
  const passThroughStatus = isThrough
    ? normalizePassThroughStatus(p.pass_through_status ?? currentCh.pass_through_status)
    : null;
  if (!(await assertChickenSaleRowMatchesActor(req, res, currentCh))) return;
  if (!(await assertEmployeeChickenSalePrice(req, res, breed, unitPrice))) return;
  const marginSnap = await resolveChickenSaleMarginSnap(req, res, breed, unitPrice, p);
  if (marginSnap == null) return;
  const feedBundle = await resolveEmployeeChickenFeedBundle(req, res, p, currentCh);
  if (feedBundle == null) return;
  const feedBundle2 = await resolveEmployeeChickenFeedBundle2(req, res, p, currentCh);
  if (feedBundle2 == null) return;
  const cust = normalizeChickenCustomerPayment(p, totalAmount, req.user.role);
  const recordsProfit = req.user.role === "employee";
  const marginSnapStored = recordsProfit ? marginSnap : 0;
  try {
    await run("BEGIN");
    /** Chicken sales: employees may edit at any time (no 1-hour window). */
    await reverseChickenSaleProfitEffect(currentCh);
    await applyChickenSaleFeedInventoryEffect(currentCh, { reverse: true });
    if (recordsProfit && chickenStaffSalePaymentIsCleared({ payment_status: cust.payment_status })) {
      await adjustChickenBreedAccumulatedProfit(breed, qty * marginSnap);
    }
    if (recordsProfit) {
      await applyChickenSaleFeedInventoryEffect(
        {
          created_by: req.user.username,
          feed_brand: feedBundle.feed_brand,
          feed_type: feedBundle.feed_type,
          feed_bag_qty: feedBundle.feed_bag_qty,
          feed_brand2: feedBundle2.feed_brand2,
          feed_type2: feedBundle2.feed_type2,
          feed_bag_qty2: feedBundle2.feed_bag_qty2,
        },
        { skipRoleCheck: true }
      );
    }
    await run(
      `UPDATE chicken_sales SET date=?, description=?, quantity_birds=?, weight_kg=?, unit_price=?, total_amount=?, breed=?, margin_snap=?, customer_name=?, customer_phone=?, money_paid=?, payment_status=?, delivery_status=?, through_party=?, pass_through_status=?, feed_brand=?, feed_type=?, feed_bag_qty=?, feed_line_total=?, feed_brand2=?, feed_type2=?, feed_bag_qty2=?, feed_line_total2=?, updated_at=? WHERE id=?`,
      [
        p.date,
        description,
        qty,
        weightKg,
        unitPrice,
        totalAmount,
        breed,
        marginSnapStored,
        cust.customer_name,
        cust.customer_phone,
        cust.money_paid,
        cust.payment_status,
        cust.delivery_status,
        throughParty,
        passThroughStatus,
        feedBundle.feed_brand,
        feedBundle.feed_type,
        feedBundle.feed_bag_qty,
        feedBundle.feed_line_total,
        feedBundle2.feed_brand2,
        feedBundle2.feed_type2,
        feedBundle2.feed_bag_qty2,
        feedBundle2.feed_line_total2,
        new Date().toISOString(),
        Number(req.params.id),
      ]
    );
    await syncChickenBreedPricesFromOwnerSale(req, breed, p, marginSnap);
    await run("COMMIT");
    res.json({ ok: true });
  } catch (err) {
    await run("ROLLBACK").catch(() => {});
    if (isChickenFeedInventoryStockError(err)) {
      return res.status(400).json({ error: err.message || "Insufficient feed inventory for this chicken sale." });
    }
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not update chicken sale." });
  }
});

app.put("/api/chicken-sales/:id/pass-through-status", auth, allowRoles("owner"), async (req, res) => {
  const id = Number(req.params.id);
  const row = await get("SELECT * FROM chicken_sales WHERE id = ?", [id]);
  if (!row) return res.status(404).json({ error: "Sale not found." });
  if (normalizeThroughParty(row.through_party) == null) {
    return res.status(400).json({ error: "Only pass-through sales have status." });
  }
  const status = normalizePassThroughStatus(req.body?.status);
  await run("UPDATE chicken_sales SET pass_through_status = ?, updated_at = ? WHERE id = ?", [
    status,
    new Date().toISOString(),
    id,
  ]);
  res.json({ ok: true });
});

app.put("/api/chicken-sales/:id/payment-status", auth, allowRoles("owner"), async (req, res) => {
  const idNum = Number(req.params.id);
  if (!Number.isFinite(idNum) || idNum < 1) {
    return res.status(400).json({ error: "Invalid sale id." });
  }
  const row = await get(
    `SELECT cs.*, u.role AS creator_role
     FROM chicken_sales cs
     LEFT JOIN users u ON u.username = cs.created_by
     WHERE cs.id = ?`,
    [idNum]
  );
  if (!row) return res.status(404).json({ error: "Sale not found." });
  const paymentStatusRaw = String(req.body?.payment_status ?? row.payment_status ?? "pending").trim().toLowerCase();
  const paymentStatus = paymentStatusRaw === "delivered" || paymentStatusRaw === "cleared" ? "delivered" : "pending";
  const deliveryStatusRaw = String(req.body?.delivery_status ?? row.delivery_status ?? "pending").trim().toLowerCase();
  const deliveryStatus = deliveryStatusRaw === "delivered" ? "delivered" : "pending";
  if (String(row.creator_role || "").toLowerCase() !== "employee") {
    return res.status(400).json({ error: "Only staff chicken sales support payment status updates here." });
  }
  const wasCleared = chickenStaffSalePaymentIsCleared(row);
  const willBeCleared = paymentStatus === "delivered";
  if (!wasCleared && willBeCleared) {
    await adjustChickenBreedAccumulatedProfit(row.breed, (Number(row.quantity_birds) || 0) * (Number(row.margin_snap) || 0));
  } else if (wasCleared && !willBeCleared) {
    await adjustChickenBreedAccumulatedProfit(row.breed, -1 * (Number(row.quantity_birds) || 0) * (Number(row.margin_snap) || 0));
  }
  await run("UPDATE chicken_sales SET payment_status = ?, delivery_status = ?, updated_at = ? WHERE id = ?", [
    paymentStatus,
    deliveryStatus,
    new Date().toISOString(),
    idNum,
  ]);
  res.json({ ok: true });
});

app.delete("/api/chicken-sales/:id", auth, allowRoles("owner", "employee"), async (req, res) => {
  const idNum = Number(req.params.id);
  const row = await get("SELECT * FROM chicken_sales WHERE id = ?", [idNum]);
  if (!row) return res.status(404).json({ error: "Record not found." });
  if (req.user.role !== "owner") {
    const creator = await get("SELECT role FROM users WHERE username = ?", [row.created_by]);
    if (creator?.role !== "employee" || row.created_by !== req.user.username) {
      return res.status(403).json({ error: "You can only delete your own chick sales." });
    }
  }
  try {
    await run("BEGIN");
    await reverseChickenSaleProfitEffect(row);
    await applyChickenSaleFeedInventoryEffect(row, { reverse: true });
    await run("DELETE FROM chicken_sales WHERE id = ?", [idNum]);
    await run("COMMIT");
    res.json({ ok: true });
  } catch (err) {
    await run("ROLLBACK").catch(() => {});
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not delete chicken sale." });
  }
});

/**
 * Reverses inventory / retail profit for all feed sales by `creator`, then deletes those rows.
 * Caller may wrap in a transaction.
 */
async function reverseAndDeleteFeedSalesForCreator(creator) {
  const sbRowsRev = await all("SELECT * FROM sales_bags WHERE created_by = ?", [creator]);
  for (const row of sbRowsRev) {
    const sold = Number(row.bags_sold) || 0;
    if (!sold) continue;
    try {
      await adjustInventoryBags({
        brand: row.brand,
        feedType: row.feed_type,
        bagSize: row.bag_size,
        deltaBags: sold,
        recordProfit: !isThroughPartyBagSaleRow(row),
      });
    } catch (_err) {
      // skip if no matching inventory
    }
  }

  const skRowsToClear = await all("SELECT * FROM sales_kg WHERE created_by = ?", [creator]);
  const kgProductsAffected = new Map();
  for (const row of skRowsToClear) {
    const brandKey = resolveBrandKey(row.brand);
    const key = `${brandKey}|${normalizeFeedType(row.feed_type)}`;
    if (!kgProductsAffected.has(key)) {
      kgProductsAffected.set(key, { brandKey, feedType: row.feed_type });
    }
  }
  const kgConsumedBeforeDelete = new Map();
  for (const [key, prod] of kgProductsAffected) {
    kgConsumedBeforeDelete.set(key, await countBagsOpenedForKgProduct(prod.brandKey, prod.feedType));
  }
  for (const row of skRowsToClear) {
    if (row.retail_margin_per_kg != null && Number(row.retail_margin_per_kg) !== 0) {
      try {
        await adjustRetailAccumulatedProfit(
          resolveBrandKey(row.brand),
          row.feed_type,
          -Number(row.kg_sold) * Number(row.retail_margin_per_kg)
        );
      } catch (_err) {
        // ignore
      }
    }
  }

  for (const [key, prod] of kgProductsAffected) {
    const before = kgConsumedBeforeDelete.get(key) || 0;
    const bagSize = catalogBagSizeForFeed(prod.brandKey, prod.feedType);
    const creatorRows = skRowsToClear.filter(
      (r) =>
        resolveBrandKey(r.brand) === prod.brandKey &&
        normalizeFeedType(r.feed_type) === normalizeFeedType(prod.feedType)
    );
    const allProductRows = await getSalesKgRowsForProduct(prod.brandKey, prod.feedType);
    const remainingRows = allProductRows.filter((r) => !creatorRows.some((c) => Number(c.id) === Number(r.id)));
    const wm = await getRetailWeightKgByKeyMap();
    const after = totalBagsOpenedFromKgSalesChronological(remainingRows, wm);
    const restore = before - after;
    if (restore <= 0) continue;
    try {
      await adjustInventoryBags({
        brand: prod.brandKey,
        feedType: prod.feedType,
        bagSize,
        deltaBags: restore,
        recordProfit: false,
      });
    } catch (_err) {
      // skip if no matching inventory
    }
  }

  const sbDel = await run("DELETE FROM sales_bags WHERE created_by = ?", [creator]);
  const skDel = await run("DELETE FROM sales_kg WHERE created_by = ?", [creator]);
  return {
    sales_bags: sbDel?.changes || 0,
    sales_kg: skDel?.changes || 0,
  };
}

/**
 * Wipes all bag sales, kg sales, and chicken sales for every user, reversing stock and profit effects.
 * Inventory / retail pricing rows remain; only transactional sales lines are removed. Owner-only.
 */
async function wipeAllSalesDataForAllUsers() {
  const users = await all("SELECT username FROM users");
  let salesBags = 0;
  let salesKg = 0;
  let chickenSales = 0;
  for (const { username } of users) {
    const d = await reverseAndDeleteFeedSalesForCreator(username);
    salesBags += d.sales_bags;
    salesKg += d.sales_kg;
    chickenSales += await reverseAndDeleteChickenSalesForCreator(username);
  }
  await run("UPDATE chicken_breeds SET accumulated_profit = 0");
  await run("UPDATE retail_feed_pricing SET accumulated_profit = 0");
  return {
    sales_bags: salesBags,
    sales_kg: salesKg,
    chicken_sales: chickenSales,
    usersProcessed: users.length,
  };
}

/** Same wipe as POST /api/admin/wipe-all-sales-data; for CLI (`node scripts/wipe-all-sales.js`). */
async function runWipeAllSalesDataCli() {
  await ensureTenantInitialized("amana");
  await run("BEGIN TRANSACTION");
  try {
    const stats = await wipeAllSalesDataForAllUsers();
    await run("COMMIT");
    return stats;
  } catch (err) {
    try {
      await run("ROLLBACK");
    } catch (_e) {
      // ignore
    }
    throw err;
  }
}

/**
 * Delete one `sales_bags` row like `DELETE /api/sales/bags/:id` (restore stock / reverse margin profit).
 * For CLI: `node scripts/delete-feed-bag-sale.js --id 12` or `--date 01/05/2026 --brand "Sigma Feeds" --feed "Growers bags" --bags 2`
 */
async function deleteFeedBagSaleRowById(idNum) {
  const current = await get("SELECT * FROM sales_bags WHERE id = ?", [idNum]);
  if (!current) {
    throw new Error(`No bag sale found with id ${idNum}.`);
  }
  try {
    await adjustInventoryBags({
      brand: current.brand,
      feedType: current.feed_type,
      bagSize: current.bag_size,
      deltaBags: Number(current.bags_sold),
      recordProfit: !isThroughPartyBagSaleRow(current),
    });
  } catch (error) {
    const msg = String(error?.message || "");
    if (!msg.includes("No matching feed inventory item found")) throw error;
    // Owner may have deleted the inventory line already; still allow sale cleanup.
  }
  await run("DELETE FROM sales_bags WHERE id = ?", [idNum]);
  return current;
}

function argvFlagValue(flag) {
  const i = process.argv.indexOf(flag);
  if (i === -1 || i + 1 >= process.argv.length) return null;
  return process.argv[i + 1];
}

function argvHasFlag(flag) {
  return process.argv.includes(flag);
}

/** Parses `--brand` / `--feed` and fixes `npm ... --brand "Sigma"--feed Growers` (missing space â†’ merged token). */
function argvBrandAndFeedForDeleteCli() {
  let brand = argvFlagValue("--brand");
  let feedType = argvFlagValue("--feed");
  const brandIdx = process.argv.indexOf("--brand");
  if (brand && brand.includes("--feed")) {
    const idx = brand.indexOf("--feed");
    const inlineFeed = brand.slice(idx + 6).trim();
    brand = brand.slice(0, idx).trim();
    if (inlineFeed) feedType = feedType || inlineFeed;
  }
  if (!feedType && brandIdx !== -1 && brandIdx + 2 < process.argv.length) {
    const next = process.argv[brandIdx + 2];
    if (next && !String(next).startsWith("--")) {
      feedType = next;
    }
  }
  return { brand, feedType };
}

function inventoryDbPathForHint() {
  const dataDir = process.env.AMANA_DATA_DIR || path.join(__dirname, "data");
  return path.join(dataDir, "inventory.db");
}

async function formatBagSaleDeleteNoMatchHint(dateStr, brand, feedType, bagsSold) {
  const day = normalizeInventoryDate(dateStr);
  const dbPath = inventoryDbPathForHint();
  const recent = await all(
    "SELECT id, date, brand, feed_type, bag_size, bags_sold, created_by FROM sales_bags ORDER BY id DESC LIMIT 50"
  );
  const sameDay = day ? recent.filter((r) => normalizeInventoryDate(r.date) === day) : [];
  const lines = [];
  lines.push(`Database file used: ${dbPath}`);
  if (day && sameDay.length) {
    lines.push(`Rows on ${day}:`);
    for (const r of sameDay) {
      lines.push(
        `  id=${r.id}  brand=${r.brand}  feed_type=${r.feed_type}  ${r.bag_size}kg  bags_sold=${r.bags_sold}  created_by=${r.created_by}`
      );
    }
  } else {
    lines.push(`No rows on calendar day ${day || dateStr} in this database.`);
    if (recent.length) {
      lines.push("Latest bag sales (up to 15):");
      for (const r of recent.slice(0, 15)) {
        lines.push(
          `  id=${r.id}  date=${r.date}  ${r.brand}  ${r.feed_type}  bags=${r.bags_sold}  by=${r.created_by}`
        );
      }
    }
  }
  lines.push(
    'Tip: use full catalog names, e.g. --brand "Sigma Feeds" --feed "Growers bags" (note the space before --feed). Or delete by id from the app: --id <n>.'
  );
  if (brand || feedType) {
    lines.push(`You searched: brand=${JSON.stringify(brand)} feed_type=${JSON.stringify(feedType)} bags=${bagsSold}`);
  }
  return `\n${lines.join("\n")}`;
}

/** Same calendar day + brand + bags count (ignores feed type) â€” use only when unique. */
async function findFeedBagSalesByDateBrandBags(dateStr, brand, bagsSold) {
  const day = normalizeInventoryDate(dateStr);
  if (!day) return [];
  const wantBags = Number(bagsSold);
  if (!Number.isFinite(wantBags) || wantBags < 1) return [];
  const rows = await all("SELECT * FROM sales_bags ORDER BY id DESC");
  return rows.filter(
    (r) =>
      normalizeInventoryDate(r.date) === day &&
      normalizeBrand(r.brand) === normalizeBrand(brand) &&
      Number(r.bags_sold) === wantBags
  );
}

/** Find bag sales matching calendar date (DD/MM/YYYY), brand, feed type, and bags count (normalized like inventory). */
async function findFeedBagSalesMatchingCriteria(dateStr, brand, feedType, bagsSold) {
  const day = normalizeInventoryDate(dateStr);
  if (!day) {
    throw new Error(`Invalid sale date "${dateStr}". Use DD/MM/YYYY (e.g. 01/05/2026).`);
  }
  const wantBags = Number(bagsSold);
  if (!Number.isFinite(wantBags) || wantBags < 1) {
    throw new Error("bags must be a positive number.");
  }
  const rows = await all("SELECT * FROM sales_bags ORDER BY id DESC");
  return rows.filter(
    (r) =>
      normalizeInventoryDate(r.date) === day &&
      normalizeBrand(r.brand) === normalizeBrand(brand) &&
      normalizeFeedType(r.feed_type) === normalizeFeedType(feedType) &&
      Number(r.bags_sold) === wantBags
  );
}

async function runDeleteFeedBagSaleCli() {
  await ensureTenantInitialized("amana");
  const idRaw = argvFlagValue("--id");
  const dryRun = argvHasFlag("--dry-run");

  if (idRaw != null) {
    const idNum = Number(idRaw);
    if (!Number.isFinite(idNum) || idNum < 1) {
      throw new Error("Invalid --id (expected a positive integer).");
    }
    const row = await get("SELECT * FROM sales_bags WHERE id = ?", [idNum]);
    if (!row) throw new Error(`No bag sale found with id ${idNum}.`);
    if (dryRun) {
      return { dryRun: true, matched: [row], deletedId: null };
    }
    await run("BEGIN TRANSACTION");
    try {
      await deleteFeedBagSaleRowById(idNum);
      await run("COMMIT");
    } catch (err) {
      try {
        await run("ROLLBACK");
      } catch (_e) {
        // ignore
      }
      throw err;
    }
    return { dryRun: false, matched: [row], deletedId: idNum };
  }

  const dateStr = argvFlagValue("--date");
  const { brand, feedType } = argvBrandAndFeedForDeleteCli();
  const bagsStr = argvFlagValue("--bags");
  if (!dateStr || !brand || !feedType || bagsStr == null) {
    throw new Error(
      "Usage: node scripts/delete-feed-bag-sale.js --id <n> [--dry-run]\n" +
        "   or: node scripts/delete-feed-bag-sale.js --date DD/MM/YYYY --brand \"Sigma Feeds\" --feed \"Growers bags\" --bags 2 [--dry-run]\n" +
        "   or: same with --fuzzy to match by date + brand + bag count only when exactly one row matches.\n" +
        '   PowerShell: leave a space between closing quote and --feed, e.g. --brand \"Sigma Feeds\" --feed \"Growers bags\"'
    );
  }
  let matches = await findFeedBagSalesMatchingCriteria(dateStr, brand, feedType, bagsStr);
  if (matches.length === 0 && argvHasFlag("--fuzzy")) {
    const fuzzy = await findFeedBagSalesByDateBrandBags(dateStr, brand, bagsStr);
    if (fuzzy.length === 1) {
      matches = fuzzy;
    } else if (fuzzy.length > 1) {
      const ids = fuzzy.map((m) => `${m.id}(${m.feed_type})`).join(", ");
      const hint = await formatBagSaleDeleteNoMatchHint(dateStr, brand, feedType, bagsStr);
      throw new Error(`--fuzzy found multiple rows on that date for this brand and bag count: ${ids}.${hint}`);
    }
  }
  if (matches.length === 0) {
    const hint = await formatBagSaleDeleteNoMatchHint(dateStr, brand, feedType, bagsStr);
    throw new Error(
      "No matching bag sale rows (check date, brand, feed type, and bag count). If the sale is on Render, set AMANA_DATA_DIR to your disk mount path, or use --fuzzy when only one Sigma line matches that day and bag count." +
        hint
    );
  }
  if (matches.length > 1) {
    const ids = matches.map((m) => m.id).join(", ");
    throw new Error(
      `Multiple rows match (${ids}). Use --id <id> with one of these, or narrow the criteria.`
    );
  }
  const only = matches[0];
  if (dryRun) {
    return { dryRun: true, matched: [only], deletedId: null };
  }
  await run("BEGIN TRANSACTION");
  try {
    await deleteFeedBagSaleRowById(Number(only.id));
    await run("COMMIT");
  } catch (err) {
    try {
      await run("ROLLBACK");
    } catch (_e) {
      // ignore
    }
    throw err;
  }
  return { dryRun: false, matched: [only], deletedId: Number(only.id) };
}

/** Owner: remove all sales history (owner + staff) with full stock/profit reversals. */
app.post("/api/admin/wipe-all-sales-data", auth, allowRoles("owner"), async (_req, res) => {
  try {
    await run("BEGIN TRANSACTION");
    const stats = await wipeAllSalesDataForAllUsers();
    await run("COMMIT");
    res.json({ ok: true, ...stats });
  } catch (err) {
    try {
      await run("ROLLBACK");
    } catch (_rollbackErr) {
      // ignore
    }
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: err.message || "Could not wipe sales data." });
  }
});

app.use(
  express.static(PUBLIC_DIR, {
    dotfiles: "allow",
    setHeaders(res, filePath) {
      const lower = String(filePath || "").toLowerCase();
      if (lower.endsWith(".html") || lower.endsWith("app.js")) {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");
      }
    },
  })
);

/** SPA fallback: only for GET/HEAD. Unknown /api/* or other methods return JSON (no broken sendFile). */
app.use((req, res) => {
  if (req.path.startsWith("/api")) {
    return res.status(404).json({ error: "Not found." });
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    return res.status(404).json({ error: "Not found." });
  }
  if (!fs.existsSync(INDEX_HTML)) {
    return res.status(500).type("text").send("Server error: index.html is missing from the public folder.");
  }
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.sendFile(INDEX_HTML, { dotfiles: "allow" }, (err) => {
    if (err) {
      // eslint-disable-next-line no-console
      console.error("sendFile index.html:", err.message);
      if (!res.headersSent) res.status(500).send("Could not load the application.");
    }
  });
});

let httpServer = null;

async function startServer(port = PORT) {
  if (httpServer) return httpServer;
  await ensureTenantInitialized("amana");
  await ensureTenantInitialized("terry");
  await ensureTenantInitialized("cess");
  await ensureTenantInitialized("terry-and-cess");
  await ensureTenantInitialized("maina-faith-cess");
  await ensureTenantInitialized("shop");
  await ensureTenantInitialized("nahah");
  await ensureTenantInitialized("rose");
  await ensureTenantInitialized("home-chickens");
  await ensureTenantInitialized("car-imports");
  await ensureTenantInitialized("autogas");
  await ensureTenantInitialized("spark-plugs");
  await ensureTenantInitialized("ufaray");
  await ensureTenantInitialized("water-bills");
  await ensureTenantInitialized("electricity-bills");

  await new Promise((resolve, reject) => {
    httpServer = app
      .listen(port, () => {
        // eslint-disable-next-line no-console
        console.log(`Amana Inventory server running at http://localhost:${port} (build 2026-12-30-spark-plugs-portal)`);
        resolve();
      })
      .on("error", reject);
  });

  return httpServer;
}

async function stopServer() {
  if (!httpServer) return;
  await new Promise((resolve, reject) => {
    httpServer.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
  httpServer = null;
}

/**
 * Change brand (and canonical feed type) on one Sales Per Kg row; adjusts Feed Inventory like PUT with a brand change.
 */
async function reassignSalesKgRowBrand(idNum, newBrandRaw, options = {}) {
  const current = await get("SELECT * FROM sales_kg WHERE id = ?", [Number(idNum)]);
  if (!current) {
    throw new Error(`No kg sale found with id ${idNum}.`);
  }
  const brandKey = resolveBrandKey(newBrandRaw);
  const items = catalogForActiveTenant()[brandKey];
  const newFeedType =
    options.feedType != null && String(options.feedType).trim() !== ""
      ? feedCatalogTypeValue(brandKey, options.feedType)
      : feedCatalogTypeValue(brandKey, current.feed_type);
  if (!items || !items.some((i) => normalizeFeedType(i.type) === normalizeFeedType(newFeedType))) {
    throw new Error(`Invalid brand/feed type for ${brandKey}: ${newFeedType}`);
  }
  const catalogBagSize = catalogBagSizeForFeed(brandKey, newFeedType);
  const currentBrandKey = resolveBrandKey(current.brand);
  const currentBagSize = catalogBagSizeForFeed(currentBrandKey, current.feed_type);
  if (
    currentBrandKey === brandKey &&
    normalizeFeedType(current.feed_type) === normalizeFeedType(newFeedType)
  ) {
    return { ok: true, unchanged: true, row: current };
  }

  const isThrough = normalizeThroughParty(current.through_party) != null;
  const weightMap = await getRetailWeightKgByKeyMap();
  const dateCanon = normalizeInventoryDate(current.date) || String(current.date || "").trim();
  const kgSold = Number(current.kg_sold);
  const pricePerKg = Number(current.price_per_kg);
  const bagOpened = Math.max(0, Math.floor(Number(current.bag_opened ?? 0)));
  const totalAmount = kgSold * pricePerKg;
  const effBagSizeNew = effectiveKgPerOpenedBagForDisplay(weightMap, brandKey, newFeedType);

  const rfNew = await getRetailFeedLine(brandKey, newFeedType);
  const newRetailSnap = rfNew ? Number(rf.profit_margin_per_kg) || 0 : null;
  if (current.retail_margin_per_kg != null && Number(current.retail_margin_per_kg) !== 0) {
    await adjustRetailAccumulatedProfit(
      currentBrandKey,
      current.feed_type,
      -Number(current.kg_sold) * Number(current.retail_margin_per_kg)
    );
  }
  if (newRetailSnap != null) {
    await adjustRetailAccumulatedProfit(brandKey, newFeedType, kgSold * newRetailSnap);
  }

  const productKeys = [
    { brandKey: currentBrandKey, feedType: current.feed_type, catalogBagSize: currentBagSize },
    { brandKey, feedType: newFeedType, catalogBagSize },
  ];

  const rowsAfterNewSim = (await getSalesKgRowsForProduct(brandKey, newFeedType))
    .filter((r) => Number(r.id) !== Number(idNum))
    .concat([
      {
        ...current,
        id: Number(idNum),
        date: dateCanon,
        brand: brandKey,
        feed_type: newFeedType,
        kg_sold: kgSold,
        bag_opened: bagOpened,
      },
    ]);
  const putMetrics = enrichSalesKgPoolMetrics(
    sortSalesKgRowsChronological(rowsAfterNewSim),
    effBagSizeNew
  );
  const incrementalStored = putMetrics.get(Number(idNum))?.bags_sold_row_delta ?? Number(current.bags_sold || 0);

  for (const prod of productKeys) {
    const rowsBefore = await getSalesKgRowsForProduct(prod.brandKey, prod.feedType);
    const before = totalBagsOpenedFromKgSalesChronological(rowsBefore, weightMap);
    let rowsAfter;
    if (
      prod.brandKey === currentBrandKey &&
      normalizeFeedType(prod.feedType) === normalizeFeedType(current.feed_type)
    ) {
      rowsAfter = rowsBefore.filter((r) => Number(r.id) !== Number(idNum));
    } else if (
      prod.brandKey === brandKey &&
      normalizeFeedType(prod.feedType) === normalizeFeedType(newFeedType)
    ) {
      rowsAfter = rowsAfterNewSim;
    } else {
      continue;
    }
    const after = totalBagsOpenedFromKgSalesChronological(rowsAfter, weightMap);
    const invDelta = after - before;
    if (invDelta === 0) continue;
    await adjustInventoryBags({
      brand: prod.brandKey,
      feedType: prod.feedType,
      bagSize: prod.catalogBagSize,
      deltaBags: -invDelta,
      recordProfit: !isThrough,
    });
  }

  const nowIso = new Date().toISOString();
  await run(
    `UPDATE sales_kg SET brand=?, feed_type=?, bags_sold=?, total_amount=?, retail_margin_per_kg=?, updated_at=? WHERE id=?`,
    [brandKey, newFeedType, incrementalStored, totalAmount, newRetailSnap, nowIso, Number(idNum)]
  );
  const updated = await get("SELECT * FROM sales_kg WHERE id = ?", [Number(idNum)]);
  return {
    ok: true,
    id: Number(idNum),
    from: { brand: current.brand, feed_type: current.feed_type },
    to: { brand: brandKey, feed_type: newFeedType },
    row: updated,
  };
}

async function findSalesKgRowsMatchingCriteria({ dateStr, brand, feedType, createdBy }) {
  const day = normalizeInventoryDate(dateStr);
  if (!day) {
    throw new Error(`Invalid date "${dateStr}". Use DD/MM/YYYY.`);
  }
  const rows = await all("SELECT * FROM sales_kg ORDER BY id DESC");
  return rows.filter((r) => {
    if (normalizeInventoryDate(r.date) !== day) return false;
    if (brand && normalizeBrand(r.brand) !== normalizeBrand(brand)) return false;
    if (feedType && normalizeFeedType(r.feed_type) !== normalizeFeedType(feedType)) return false;
    if (createdBy && String(r.created_by || "").trim() !== String(createdBy).trim()) return false;
    return true;
  });
}

async function runReassignSalesKgBrandCli() {
  await ensureTenantInitialized("amana");
  const dryRun = argvHasFlag("--dry-run");
  const idRaw = argvFlagValue("--id");
  const toBrand = argvFlagValue("--to-brand");
  if (!toBrand) {
    throw new Error(
      'Usage: node scripts/reassign-sales-kg-brand.js --id <n> --to-brand "Isinya Feeds" [--dry-run]\n' +
        '   or: node scripts/reassign-sales-kg-brand.js --date DD/MM/YYYY --from-brand Sigma --feed Starter --to-brand "Isinya Feeds" [--created-by user] [--dry-run]'
    );
  }

  let matches = [];
  if (idRaw != null) {
    const idNum = Number(idRaw);
    if (!Number.isFinite(idNum) || idNum < 1) throw new Error("Invalid --id.");
    const row = await get("SELECT * FROM sales_kg WHERE id = ?", [idNum]);
    if (!row) throw new Error(`No kg sale found with id ${idNum}.`);
    matches = [row];
  } else {
    const dateStr = argvFlagValue("--date");
    const fromBrand = argvFlagValue("--from-brand");
    const feedType = argvFlagValue("--feed");
    const createdBy = argvFlagValue("--created-by");
    if (!dateStr || !fromBrand) {
      throw new Error("Provide --date and --from-brand, or use --id.");
    }
    matches = await findSalesKgRowsMatchingCriteria({ dateStr, brand: fromBrand, feedType, createdBy });
  }

  if (!matches.length) {
    throw new Error("No matching Sales Per Kg rows.");
  }
  if (matches.length > 1) {
    throw new Error(
      `Multiple rows match (${matches.length}). Use --id or narrow with --feed / --created-by.\n` +
        matches.map((r) => `  id=${r.id}  ${r.date}  ${r.brand}  ${r.feed_type}  kg=${r.kg_sold}  by=${r.created_by}`).join("\n")
    );
  }

  const row = matches[0];
  if (dryRun) {
    return {
      dryRun: true,
      wouldReassign: { id: row.id, from: row.brand, feed_type: row.feed_type, toBrand: resolveBrandKey(toBrand) },
    };
  }

  await run("BEGIN TRANSACTION");
  try {
    const result = await reassignSalesKgRowBrand(row.id, toBrand, {
      feedType: argvFlagValue("--to-feed") || undefined,
    });
    await run("COMMIT");
    return result;
  } catch (err) {
    try {
      await run("ROLLBACK");
    } catch (_e) {
      // ignore
    }
    throw err;
  }
}

module.exports = {
  startServer,
  stopServer,
  runWipeAllSalesDataCli,
  runDeleteFeedBagSaleCli,
  runReassignSalesKgBrandCli,
  reassignSalesKgRowBrand,
};

if (require.main === module) {
  startServer().catch((error) => {
    // eslint-disable-next-line no-console
    console.error("Failed to initialize database", error);
    process.exit(1);
  });
}
