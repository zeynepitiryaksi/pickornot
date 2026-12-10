/** Sorgu ücreti (XLM). Sözleşmedeki query_fee ile aynı olmalı: 0.1 XLM = 1.000.000 stroop. */
export const FEE_XLM = "0.1";

/** Testnet ağ parolası; cüzdan başka ağdaysa ödeme başlamadan uyarırız. */
export const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";

/** Sunucu adresi. Boşsa aynı kökene gider (geliştirmede Vite /api'yi yönlendirir). */
export const API_BASE: string = import.meta.env.VITE_API_URL ?? "";
