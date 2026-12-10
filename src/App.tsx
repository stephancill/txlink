import {
  type DisplayField,
  type DisplayFieldGroup,
  type DisplayModel,
  type ExternalDataProvider,
  type RegistryIndex,
  type TrustedTokens,
  type TypedData,
  fetchPrebuiltRegistryIndex,
  format as formatClearSigning,
  formatTypedData,
  isFieldGroup,
} from "@ethereum-sourcify/clear-signing";
import { whatsabi } from "@shazow/whatsabi";
import { useMutation, useQuery } from "@tanstack/react-query";
import { blo } from "blo";
import { createParser, parseAsInteger, useQueryState } from "nuqs";
import * as React from "react";
import {
  type Abi,
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  decodeFunctionData,
  erc20Abi,
  ethAddress,
  type Hex,
  hexToBigInt,
  formatUnits,
  hexToString,
  http,
  isAddress,
  isHex,
  type PublicClient,
  stringToHex,
} from "viem";
import { mainnet } from "viem/chains";
import { useConnect, useConnection, useConnectors, useDisconnect, useWalletClient } from "wagmi";
import { fetchChainInfo, getPublicClient, switchToChain, type JsonRpcProvider } from "./lib/chain";

type JsonObject = Record<string, unknown>;

type StoredRequest = {
  id: string;
  address?: string;
  method: string;
  chainId: number;
  params: unknown;
  status: "pending" | "completed" | "failed";
  resultType?: "string" | "json" | null;
  result?: unknown;
  error?: string | null;
  completedBy?: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  expiresAt: string;
};

type Stats = {
  total: number;
  pending: number;
  completed: number;
  failed: number;
};

type CalldataTarget = {
  to: string;
  data: Hex;
  from?: string;
  value?: bigint;
};

const ensClient = createPublicClient({
  chain: mainnet,
  transport: http("https://evm.stupidtech.net/v1/1", { timeout: 5_000 }),
});

const clearSigningSamples = [
  {
    name: "USDC Transfer",
    description: "Send USDC stablecoin to another address",
    params: {
      to: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
      data: "0xa9059cbb000000000000000000000000d8da6bf26964af9d7eed9e03e53415d37aa9604500000000000000000000000000000000000000000000000000000000000003e8",
    },
  },
  {
    name: "Uniswap V3 Swap",
    description: "Token swap on the Uniswap V3 SwapRouter02",
    params: {
      to: "0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45",
      data: "0x04e45aaf000000000000000000000000e73d53e3a982ab2750a0b76f9012e18b256cc243000000000000000000000000955d5c14c8d4944da1ea7836bd44d54a8ec35ba10000000000000000000000000000000000000000000000000000000000002710000000000000000000000000a22f1ac02b5fc04f2e355c30aebfd82a7465b2500000000000000000000000000000000000000000000000a2a15d09519be000000000000000000000000000000000000000000000000e47e1f99bfc71ff5996f80000000000000000000000000000000000000000000000000000000000000000",
    },
  },
  {
    name: "Lido stETH Submit",
    description: "Stake ETH via Lido to receive stETH",
    params: {
      to: "0xae7ab96520de3a18e5e111b5eaab095312d7fe84",
      data: "0xa1903eab0000000000000000000000006dc9657c2d90d57cadffb64239242d06e6103e43",
      value: "0x63addbd635abd1a",
    },
  },
  {
    name: "Aave V3 Supply",
    description: "Supply assets to the Aave V3 lending pool",
    params: {
      to: "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2",
      data: "0x617ba037000000000000000000000000cd5fe23c85820f7b72d0926fc9b05b43e359b7ee0000000000000000000000000000000000000000000000002e6eb7bdd84f244b0000000000000000000000007221b104fba7701084759fd25faca19ac63008550000000000000000000000000000000000000000000000000000000000000000",
    },
  },
  {
    name: "WETH Deposit",
    description: "Wrap ETH into WETH",
    params: {
      to: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2",
      data: "0xd0e30db0",
      value: "0x440aa47cbd000",
    },
  },
  {
    name: "1inch Swap",
    description: "Token swap via 1inch Aggregation Router V6",
    params: {
      to: "0x111111125421ca6dc452d289314280a0f8842a65",
      data: "0x07ed2379000000000000000000000000990636ecb3ff04d33d92e970d3d588bf5cd8d086000000000000000000000000e6264d3cc0948675e81e59d0fa2fd8e19cebf1f0000000000000000000000000eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee000000000000000000000000990636ecb3ff04d33d92e970d3d588bf5cd8d086000000000000000000000000d8da6bf26964af9d7eed9e03e53415d37aa9604500000000000000000000000000000000000018a6e32246c99c60ad85000000000000000000000000000000000000000000000000000000004ddc0a99119f757b00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000120000000000000000000000000000000000000000000000000000000000000018300000000000000000000000000000000016500014f0001050000c900004e00a0744c8c09e6264d3cc0948675e81e59d0fa2fd8e19cebf1f0cfd59c0f530db36eea8ccbfe744f01fe3556925e00000000000000000000000000000000000000327cb2734119d3b7a9000000000c20e6264d3cc0948675e81e59d0fa2fd8e19cebf1f077949cad6f504bbb59886423127d17687babccbf6ae4071118002dc6c077949cad6f504bbb59886423127d17687babccbf0000000000000000000000000000000000000000000000004d77e160fbaa3c49e6264d3cc0948675e81e59d0fa2fd8e19cebf1f04101c02aaa39b223fe8d0a0e5c4f27ead9083c756cc200042e1a7d4d000000000000000000000000000000000000000000000000000000000000000000a0f2fa6b66eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee0000000000000000000000000000000000000000000000004e4033d12794aead00000000000000000005f7744d630968c061111111125421ca6dc452d289314280a0f8842a6500000000000000000000000000000000000000000000000000000000006963f2b1",
    },
  },
  {
    name: "Aave V3 Borrow",
    description: "Borrow assets from the Aave V3 lending pool",
    params: {
      to: "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2",
      data: "0xa415bcad000000000000000000000000dac17f958d2ee523a2206206994597c13d831ec7000000000000000000000000000000000000000000000000000000006553f100000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000000000000000000000000000000b964f15f863d00cd4819ca0e774f7af8c5200fe",
    },
  },
  {
    name: "Safe Factory",
    description: "Deploy a new Safe multisig wallet via SafeProxyFactory",
    params: {
      to: "0x14f2982d601c9458f93bd70b218933a6f8165e7b",
      data: "0x1688f0b9000000000000000000000000ff51a5898e281db6dfc7855790607438df2ca44b000000000000000000000000000000000000000000000000000000000000006000000000000000000000000000000000847924ad0e10568fa37f43eac0d2edfb0000000000000000000000000000000000000000000000000000000000000184b63e800d000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000016000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000002000000000000000000000000bce5d9f94a897eac31cc0b039906ece65e263aac000000000000000000000000be0b407782a7599380fa726db315340126d62229000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000",
    },
  },
] satisfies Array<{
  name: string;
  description: string;
  params: { to: string; data: string; value?: string };
}>;

let clearSigningRegistryIndexPromise: Promise<RegistryIndex> | null = null;

function getClearSigningRegistryIndex() {
  clearSigningRegistryIndexPromise ??= fetchPrebuiltRegistryIndex();
  return clearSigningRegistryIndexPromise;
}

type AbiInput = {
  name?: string;
  type?: string;
  internalType?: string;
  components?: AbiInput[];
};

type SourcifyV2Contract = {
  abi?: unknown;
  compilation?: {
    name?: unknown;
  };
  match?: unknown;
};

function createSourcifyV2AbiLoader(chainId: number) {
  const loader = {
    name: "SourcifyV2ABILoader",
    async getContract(address: string) {
      const url = new URL(`https://sourcify.dev/server/v2/contract/${chainId}/${address}`);
      url.searchParams.set("fields", "abi,compilation");

      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Sourcify v2 ${response.status}: ${response.statusText}`);
      }

      const result = (await response.json()) as SourcifyV2Contract;
      if (!Array.isArray(result.abi)) {
        throw new Error("Sourcify v2 response did not include an ABI");
      }

      return {
        abi: result.abi,
        name: typeof result.compilation?.name === "string" ? result.compilation.name : null,
        ok: result.match === "match" || result.match === "exact_match",
        loader,
        loaderResult: result,
      };
    },
    async loadABI(address: string) {
      return (await loader.getContract(address)).abi;
    },
  };

  return loader;
}

function alertClass(destructive = false) {
  return destructive ? "text-red-700" : "text-gray-700";
}

function safeJsonStringify(value: unknown, space?: number) {
  return JSON.stringify(
    value,
    (_, v) => {
      if (typeof v === "bigint") return v.toString();
      return v;
    },
    space,
  );
}

function buildRequestPath({
  method,
  chainId,
  params,
}: {
  method: string;
  chainId: number;
  params: unknown;
}) {
  const searchParams = new URLSearchParams({
    method,
    chainId: String(chainId),
    params: JSON.stringify(params),
  });

  return `/?${searchParams.toString()}`;
}

function decodePersonalSignMessage(value: unknown) {
  if (typeof value !== "string") return null;
  if (!isHex(value)) return value;

  try {
    return hexToString(value);
  } catch {
    return value;
  }
}

type WalletSignCall = {
  address?: string;
  type?: string;
  data: unknown;
};

// Address sentinel that signals "substitute the connected account's address"
// for a request that omits a concrete account up front. It lets an agent prepare
// a request (including ABI-encoded calldata) before the user's address is known.
const SUBSTITUTE_ACCOUNT = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
// When the sentinel is embedded in hex calldata it is the bare 20 address bytes
// with no `0x` prefix, so embedded-aware methods also look for this value.
const SUBSTITUTE_ACCOUNT_HEX = SUBSTITUTE_ACCOUNT.slice(2);

// Methods whose params may carry the sentinel.
const SENTINEL_SUBSTITUTION_METHODS = new Set(["wallet_sign", "wallet_sendCalls"]);
// Methods whose params embed the sentinel inside hex calldata, where it appears as
// the bare 20 address bytes with no `0x` prefix.
const SENTINEL_EMBEDDED_METHODS = new Set(["wallet_sendCalls"]);

function isSubstituteAddress(address: string | undefined) {
  return typeof address === "string" && address.toLowerCase() === SUBSTITUTE_ACCOUNT;
}

// The pattern to match for a value: the `0x`-prefixed address, or (when the value
// may embed it in hex calldata) the bare 20-byte form.
function substituteSentinelPattern(embedded: boolean) {
  return embedded ? SUBSTITUTE_ACCOUNT_HEX : SUBSTITUTE_ACCOUNT;
}

// True when the sentinel appears anywhere in the value, including embedded within
// a longer string such as hex calldata.
function hasSubstituteSentinel(value: unknown, embedded = false): boolean {
  return (JSON.stringify(value) ?? "").toLowerCase().includes(substituteSentinelPattern(embedded));
}

// Deep-replace every sentinel occurrence anywhere in the request value by doing a
// case-insensitive string substitution on the JSON round-trip (matching Coinbase Keys).
function replaceSubstituteSentinel(value: unknown, replacement: string, embedded = false): unknown {
  const pattern = substituteSentinelPattern(embedded);
  const sentinelRe = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  // Embedded occurrences keep any surrounding `0x`, so substitute the bare bytes.
  const replacementValue = embedded ? replacement.replace(/^0x/i, "") : replacement;
  const text = JSON.stringify(value).replace(sentinelRe, replacementValue);
  return JSON.parse(text) as unknown;
}

function parseWalletSignCall(params: unknown): WalletSignCall | null {
  const call = Array.isArray(params) ? params[0] : params;
  if (!isJsonObject(call)) return null;
  const request = isJsonObject(call.request) ? call.request : null;
  return {
    address: typeof call.address === "string" ? call.address : undefined,
    type: request && typeof request.type === "string" ? request.type : undefined,
    data: request ? request.data : undefined,
  };
}

type WalletSignTypedData = {
  domain?: Record<string, unknown>;
  types: Record<string, Array<{ name: string; type: string }>>;
  primaryType: string;
  message: Record<string, unknown>;
};

// Extract the EIP-712 typed data payload from a wallet_sign (EIP-7871) request
// with the `0x01` type, so it can be cleared signed via formatTypedData. The
// wallet_sign v1.0 shape wraps the EIP-712 object as `request.data`.
function parseWalletSignTypedData(params: unknown[] | null): WalletSignTypedData | null {
  const call = Array.isArray(params) ? params[0] : null;
  if (!isJsonObject(call)) return null;
  const request = isJsonObject(call.request) ? call.request : null;
  if (!request || request.type !== "0x01") return null;
  const data = isJsonObject(request.data) ? request.data : null;
  if (
    !data ||
    !isJsonObject(data.domain) ||
    !isJsonObject(data.types) ||
    !isJsonObject(data.message)
  ) {
    return null;
  }
  if (typeof data.primaryType !== "string") return null;
  return {
    domain: data.domain,
    types: data.types as WalletSignTypedData["types"],
    primaryType: data.primaryType,
    message: data.message,
  };
}

// Detect wallet errors indicating `wallet_sign` is not implemented (as opposed
// to a user rejection), so we can fall back to the equivalent classic method.
function isUnsupportedMethodError(error: unknown) {
  const err = (error ?? {}) as { code?: unknown; message?: unknown };
  if (err.code === -32601) return true;
  const message = typeof err.message === "string" ? err.message.toLowerCase() : "";
  return /not supported|does not support|method not found|not implemented|unsupported|cannot find|not found/.test(
    message,
  );
}

// Build the classic JSON-RPC request equivalent to EIP-7871 wallet_sign for the
// EIP-191 versions we can express with existing methods (personal_sign 0x45,
// eth_signTypedData_v4 0x01). Requires an address for the wallet to sign from.
function buildWalletSignFallback(
  call: WalletSignCall,
  connectedAddress: string | undefined,
): { method: "personal_sign" | "eth_signTypedData_v4"; params: unknown[] } | null {
  if (call.type !== "0x45" && call.type !== "0x01") return null;
  const address = isSubstituteAddress(call.address)
    ? connectedAddress
    : (call.address ?? connectedAddress);
  if (!address) return null;

  if (call.type === "0x45") {
    const message =
      typeof call.data === "string"
        ? call.data
        : isJsonObject(call.data) && typeof call.data.message === "string"
          ? call.data.message
          : null;
    if (message == null) return null;
    const data = message.startsWith("0x") ? message : stringToHex(message);
    return { method: "personal_sign", params: [data, address] };
  }

  const typedDataJson = typeof call.data === "string" ? call.data : JSON.stringify(call.data);
  return { method: "eth_signTypedData_v4", params: [address, typedDataJson] };
}

// The human-readable "message" that a wallet_sign request signs, for echoing in
// the wrapped result: the message string (0x45) or the EIP-712 message (0x01).
function getWalletSignMessage(call: WalletSignCall): unknown | undefined {
  if (call.type === "0x45") {
    if (typeof call.data === "string") return call.data;
    if (isJsonObject(call.data) && typeof call.data.message === "string") {
      return call.data.message;
    }
    return undefined;
  }
  if (call.type === "0x01") {
    if (isJsonObject(call.data) && "message" in call.data) return call.data.message;
    return call.data;
  }
  return undefined;
}

function wrapWalletSignFallbackResult(
  signature: string,
  call: WalletSignCall | null,
  connectedAddress?: string,
) {
  const message = call ? getWalletSignMessage(call) : undefined;
  const account = call?.address ?? connectedAddress;
  const result: { signature: string; message?: unknown; account?: string } = { signature };
  if (message !== undefined) result.message = message;
  if (account) result.account = account;
  return result;
}

// EIP-1193 providers (e.g. MetaMask) may reject with plain `{ code, message }`
// objects rather than Error instances; surface their message and code.
function formatWalletError(error: unknown): string {
  if (isJsonObject(error) || error instanceof Error) {
    const err = error as { code?: unknown; message?: unknown; shortMessage?: unknown };
    const message =
      typeof err.shortMessage === "string" && err.shortMessage
        ? err.shortMessage
        : typeof err.message === "string" && err.message
          ? err.message
          : safeJsonStringify(error, 2);
    const code = typeof err.code === "number" || typeof err.code === "string" ? err.code : null;
    return code != null && !message.includes(`(${code})`) ? `${message} (${code})` : message;
  }
  return String(error);
}

async function executeWalletRequest(
  // wagmi/viem are typed for known methods; this app is intentionally generic.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  walletClient: { request: (args: any) => Promise<unknown> },
  request: { method: string; params: unknown[] },
  connectedAddress?: string,
): Promise<{
  value: unknown;
  usedWalletSignFallback: boolean;
}> {
  if (request.method !== "wallet_sign") {
    return {
      value: await walletClient.request({ method: request.method, params: request.params }),
      usedWalletSignFallback: false,
    };
  }

  try {
    return {
      value: await walletClient.request({ method: request.method, params: request.params }),
      usedWalletSignFallback: false,
    };
  } catch (err) {
    // Some wallets don't implement `wallet_sign` (ERC-7871) yet. Fall back to the
    // classic personal_sign / eth_signTypedData_v4 request when the wallet reports
    // the method as unsupported (never on a user rejection). The classic methods
    // need an account, so fallback is skipped unless one is available.
    if (isUnsupportedMethodError(err)) {
      const call = parseWalletSignCall(request.params);
      const fallback = call ? buildWalletSignFallback(call, connectedAddress) : null;
      if (fallback) {
        return {
          value: await walletClient.request({
            method: fallback.method,
            params: fallback.params,
          }),
          usedWalletSignFallback: true,
        };
      }
    }
    throw err;
  }
}

function getPersonalSignPreview(rawParams: unknown) {
  if (Array.isArray(rawParams)) {
    return {
      message: decodePersonalSignMessage(rawParams[0]),
      address: typeof rawParams[1] === "string" ? rawParams[1] : null,
    };
  }

  if (!isJsonObject(rawParams)) {
    return { message: null, address: null };
  }

  return {
    message: decodePersonalSignMessage(rawParams.message ?? rawParams.data),
    address: typeof rawParams.address === "string" ? rawParams.address : null,
  };
}

const parseAsUnsafeJson = createParser({
  parse: (query: string) => {
    const maybeDecodeOnce = (value: string) => {
      if (!value.includes("%")) return value;
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    };

    const candidates = [query, maybeDecodeOnce(query), maybeDecodeOnce(maybeDecodeOnce(query))];

    for (const candidate of candidates) {
      try {
        return JSON.parse(candidate) as unknown;
      } catch {
        // keep trying
      }
    }

    return null;
  },
  serialize: (value: unknown) => JSON.stringify(value),
});

function collectAddresses(value: unknown, out: Set<string>) {
  if (typeof value === "string") {
    if (isAddress(value)) out.add(value.toLowerCase());
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) collectAddresses(item, out);
    return;
  }

  if (isJsonObject(value)) {
    for (const item of Object.values(value)) collectAddresses(item, out);
  }
}

function parseOptionalBigInt(value: unknown) {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return BigInt(value);
  if (typeof value !== "string" || value.trim().length === 0) return undefined;

  try {
    return BigInt(value);
  } catch {
    return undefined;
  }
}

function hasClearSigningDisplay(model: DisplayModel) {
  return (
    !model.rawCalldataFallback &&
    (model.interpolatedIntent != null ||
      model.intent != null ||
      (Array.isArray(model.fields) && model.fields.length > 0))
  );
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function buildRpcParams(
  method: string,
  rawParams: unknown,
  fallbackAddress: string | undefined,
  fallbackChainId: number | undefined,
): { ok: true; params: unknown[] } | { ok: false; error: string } {
  if (!method) {
    return { ok: false, error: "Missing `method` query param." };
  }

  if (rawParams == null) {
    return {
      ok: false,
      error: "Missing or invalid `params` query param (expected JSON).",
    };
  }

  // Let advanced callers pass the exact JSON-RPC params array, except for the
  // account sentinel which is substituted even there so prepared calldata can be
  // reused across accounts.
  if (Array.isArray(rawParams)) {
    const embedded = SENTINEL_EMBEDDED_METHODS.has(method);
    const params =
      fallbackAddress &&
      SENTINEL_SUBSTITUTION_METHODS.has(method) &&
      hasSubstituteSentinel(rawParams, embedded)
        ? (replaceSubstituteSentinel(rawParams, fallbackAddress, embedded) as unknown[])
        : rawParams;
    // Wallets reject eth_sendTransaction without `from`, so fill it from the
    // connected account for the array form too, matching the object form.
    if (method === "eth_sendTransaction" && isJsonObject(params[0]) && params[0].from == null) {
      return {
        ok: true,
        params: fallbackAddress
          ? [{ ...params[0], from: fallbackAddress }, ...params.slice(1)]
          : params,
      };
    }
    return { ok: true, params };
  }

  if (!isJsonObject(rawParams)) {
    return {
      ok: false,
      error: "`params` must be a JSON object or JSON array.",
    };
  }

  // Convenience mapping for common wallet methods.
  if (method === "eth_sendTransaction") {
    const tx = { ...rawParams };
    const from = (tx.from as string | undefined) ?? fallbackAddress;
    // Some wallets/providers require `from`, but we can still show/validate the
    // request before a wallet is connected. Once connected, we will fill it.
    return { ok: true, params: [from ? { ...tx, from } : tx] };
  }

  if (method === "wallet_sendCalls") {
    // The sentinel may appear in the top-level `from`, a call target, or inside
    // ABI-encoded calldata; replace every occurrence with the connected account.
    // Without a connected account the request is left untouched (execution is
    // gated on connection, so the wallet always gets a real address).
    const substituted =
      fallbackAddress && hasSubstituteSentinel(rawParams, true)
        ? (replaceSubstituteSentinel(rawParams, fallbackAddress, true) as JsonObject)
        : rawParams;
    const calls = { ...substituted };
    const from = (calls.from as string | undefined) ?? fallbackAddress;
    // wallet_sendCalls requires `version`, `from`, and `chainId`; fill them when
    // not present from defaults / connected account / requested chain.
    if (calls.version == null) {
      calls.version = "1.0";
    }
    if (calls.chainId == null && fallbackChainId != null) {
      calls.chainId = fallbackChainId;
    }
    return { ok: true, params: [from ? { ...calls, from } : calls] };
  }

  if (method === "personal_sign") {
    const message = rawParams.message ?? rawParams.data;
    const address = (rawParams.address as string | undefined) ?? fallbackAddress;

    if (!address) {
      return {
        ok: false,
        error: "personal_sign needs an address (either in params.address or via connected wallet).",
      };
    }

    if (typeof message !== "string") {
      return {
        ok: false,
        error: "personal_sign needs `params.message` (or `params.data`) as a string.",
      };
    }

    const data = message.startsWith("0x") ? message : stringToHex(message);
    return { ok: true, params: [data, address] };
  }

  if (method === "eth_signTypedData_v4") {
    const address = (rawParams.address as string | undefined) ?? fallbackAddress;
    const typedData = rawParams.typedData ?? rawParams.data;

    if (!address) {
      return {
        ok: false,
        error:
          "eth_signTypedData_v4 needs an address (either in params.address or via connected wallet).",
      };
    }

    if (typedData == null) {
      return {
        ok: false,
        error: "eth_signTypedData_v4 needs `params.typedData` (or `params.data`).",
      };
    }

    const typedDataJson = typeof typedData === "string" ? typedData : JSON.stringify(typedData);
    return { ok: true, params: [address, typedDataJson] };
  }

  if (method === "wallet_sign" && isJsonObject(rawParams)) {
    if (fallbackAddress && hasSubstituteSentinel(rawParams)) {
      // 0xaaaa…aa sentinel: substitute the connected account's address anywhere
      // it appears. Without a connected account the request is left untouched
      // (execution is gated on connection, so the wallet always gets a real one).
      return { ok: true, params: [replaceSubstituteSentinel(rawParams, fallbackAddress)] };
    }
    return { ok: true, params: [rawParams] };
  }

  // Generic fallback: treat the provided params object as the first param.
  return { ok: true, params: [rawParams] };
}

type DecodedCall =
  | {
      ok: true;
      to: string;
      data: Hex;
      decoded: {
        functionName: string;
        args?: unknown;
        inputs?: AbiInput[];
      };
      resolvedAddress?: string;
      contractName?: string;
      tokenLabel?: string;
      clearSigning?: DisplayModel;
    }
  | {
      ok: false;
      to?: string;
      data?: string;
      error: string;
      selector?: string;
      possibleSignatures?: string[];
    };

function extractCalldataTargets(method: string | null, rpcParams: unknown[] | null) {
  if (!method || !rpcParams || rpcParams.length === 0) return [] as CalldataTarget[];

  const first = rpcParams[0];
  if (!first || typeof first !== "object") return [];

  if (method === "eth_sendTransaction") {
    const tx = first as Record<string, unknown>;
    const to = tx.to;
    const data = (tx.data ?? tx.input) as unknown;
    if (typeof to === "string" && typeof data === "string" && isHex(data) && data !== "0x") {
      const from = typeof tx.from === "string" ? tx.from : undefined;
      return [{ to, data: data as Hex, from, value: parseOptionalBigInt(tx.value) }];
    }
  }

  if (method === "wallet_sendCalls") {
    const obj = first as Record<string, unknown>;
    const calls = obj.calls;
    if (Array.isArray(calls)) {
      const out: CalldataTarget[] = [];
      for (const call of calls) {
        if (!call || typeof call !== "object") continue;
        const c = call as Record<string, unknown>;
        const to = c.to;
        const data = (c.data ?? c.callData) as unknown;
        if (typeof to === "string" && typeof data === "string" && isHex(data) && data !== "0x") {
          out.push({ to, data: data as Hex, value: parseOptionalBigInt(c.value) });
        }
      }
      return out;
    }
  }

  return [];
}

function formatAbiType(input: AbiInput | undefined) {
  const t = input?.type;
  const it = input?.internalType;
  if (t === "tuple" || (typeof t === "string" && t.startsWith("tuple"))) {
    if (typeof it === "string" && it.startsWith("struct ")) {
      const structPath = it.replace(/^struct\s+/, "").trim();
      const name = structPath.split(".").pop();
      return name ? `tuple ${name}` : "tuple";
    }
    return "tuple";
  }
  if (typeof it === "string" && it.length > 0) return it;
  return typeof t === "string" ? t : "unknown";
}

function formatBase18Significant(value: bigint) {
  if (value === 0n) return "0 x10¹⁸";

  const sign = value < 0n ? "-" : "";
  const raw = (value < 0n ? -value : value).toString();
  const padded = raw.padStart(19, "0");
  const whole = padded.slice(0, -18).replace(/^0+(?=\d)/, "");
  const fraction = padded.slice(-18);
  const decimal = `${whole}.${fraction}`;
  const firstSignificant = decimal.search(/[1-9]/);

  if (firstSignificant === -1) return "0 x10¹⁸";

  let significantSeen = 0;
  let coefficient = "";
  for (const char of decimal) {
    if (char === ".") {
      coefficient += char;
      continue;
    }

    if (significantSeen > 0 || char !== "0") significantSeen += 1;
    coefficient += char;
    if (significantSeen >= 6) break;
  }

  coefficient = coefficient.replace(/\.0*$/, "").replace(/(\.\d*?)0+$/, "$1");
  return `${sign}${coefficient} x10¹⁸`;
}

// Render a human-friendly relative time (e.g. "in 1 hour", "10 years ago") for a
// rendered date string such as the clear-signing "date" field output.
function formatRelativeTime(dateString: string): string | null {
  const timestamp = Date.parse(dateString.replace(" ", "T"));
  if (Number.isNaN(timestamp)) return null;

  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  const diffMs = timestamp - Date.now();
  const absMs = Math.abs(diffMs);

  let unit: Intl.RelativeTimeFormatUnit;
  let value: number;
  if (absMs < 45_000) {
    unit = "second";
    value = 0;
  } else if (absMs < 90 * 60_000) {
    unit = "minute";
    value = Math.trunc(diffMs / 60_000);
  } else if (absMs < 36 * 3_600_000) {
    unit = "hour";
    value = Math.trunc(diffMs / 3_600_000);
  } else if (absMs < 45 * 86_400_000) {
    unit = "day";
    value = Math.trunc(diffMs / 86_400_000);
  } else if (absMs < 547 * 86_400_000) {
    unit = "month";
    value = Math.trunc(diffMs / (30.44 * 86_400_000));
  } else {
    unit = "year";
    value = Math.round(diffMs / (365.25 * 86_400_000));
  }

  return rtf.format(value, unit);
}

// Render long calldata clamped to 3 lines, but only when it actually overflows:
// short data is shown in full with no expand chevron.
function ExpandableCalldata({ value }: { value: string }) {
  const spanRef = React.useRef<HTMLSpanElement>(null);
  const [overflows, setOverflows] = React.useState(false);

  React.useLayoutEffect(() => {
    const el = spanRef.current;
    if (!el) return;
    setOverflows(el.scrollHeight > el.clientHeight + 1);
  }, [value]);

  const clamped = (
    <span ref={spanRef} className="line-clamp-3 break-all group-open:line-clamp-none">
      {value}
    </span>
  );

  if (!overflows) return clamped;

  return (
    <details className="group">
      <summary>{clamped}</summary>
    </details>
  );
}

// Bordered, divided "parameter table" styling mirroring the stupid-wallet-2
// popup: a rounded container with 1px row separators and muted, small labels.
type SimulationRequest = {
  account: `0x${string}`;
  calls: Array<{ to: `0x${string}`; data?: Hex; value?: bigint; gas?: bigint }>;
};

function toSimulationCall(call: unknown) {
  if (!isJsonObject(call) || typeof call.to !== "string" || !isAddress(call.to)) return null;
  const data = typeof call.data === "string" && isHex(call.data) ? call.data : undefined;
  return {
    to: call.to,
    data,
    value: parseOptionalBigInt(call.value),
    gas: parseOptionalBigInt(call.gas),
  };
}

// Build an eth_simulateV1 request from the final wallet params. Returns null
// when the method isn't a transaction or the sender isn't known yet.
function getSimulationRequest({
  method,
  params,
}: {
  method: string | null;
  params: unknown[] | null;
}): SimulationRequest | null {
  const first = params?.[0];
  if (!isJsonObject(first) || typeof first.from !== "string" || !isAddress(first.from)) {
    return null;
  }
  if (isSubstituteAddress(first.from)) return null;

  const rawCalls =
    method === "eth_sendTransaction"
      ? [first]
      : method === "wallet_sendCalls" && Array.isArray(first.calls)
        ? first.calls
        : null;
  if (!rawCalls || rawCalls.length === 0) return null;

  const calls = rawCalls.map(toSimulationCall);
  if (calls.some((call) => call == null)) return null;
  return { account: first.from, calls: calls as SimulationRequest["calls"] };
}

// Arbitrary address for a state-override probe contract that returns the
// native balance of an account.
const BALANCE_PROBE_ADDRESS: `0x${string}` = "0x00000000000000000000000000000000ba1a9ce0";

// viem's traceAssetChanges drops the native balance change on some nodes: its
// post-balance helper is deployed from the zero address after a nonce reset and
// fails with "contract address collision". Measure it ourselves instead by
// calling a probe (PUSH20 account BALANCE, return it) before and after the calls.
async function simulateNativeBalanceChange({
  client,
  request,
}: {
  client: PublicClient;
  request: SimulationRequest;
}) {
  const code = `0x73${request.account.slice(2).toLowerCase()}3160005260206000f3` as Hex;
  const probe = { account: request.account, to: BALANCE_PROBE_ADDRESS, data: "0x" as Hex };
  const [pre, , post] = await client.simulateBlocks({
    blocks: [
      { calls: [probe], stateOverrides: [{ address: BALANCE_PROBE_ADDRESS, code }] },
      { calls: request.calls.map((call) => ({ ...call, account: request.account })) },
      { calls: [probe] },
    ],
  });
  const preBalance = pre?.calls[0]?.data;
  const postBalance = post?.calls[0]?.data;
  if (!preBalance || !postBalance || preBalance === "0x" || postBalance === "0x") {
    throw new Error("Could not read native balance from simulation");
  }
  return hexToBigInt(postBalance) - hexToBigInt(preBalance);
}

function getRevertReason(error: unknown) {
  if (error instanceof BaseError) {
    const reverted = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError) {
      if (reverted.reason) return reverted.reason;
      if (reverted.data?.errorName) return reverted.data.errorName;
      if (reverted.raw) return `reverted with data ${reverted.raw}`;
    }
  }
  return formatWalletError(error);
}

function SectionList({ children }: { children: React.ReactNode }) {
  return (
    <div className="divide-y divide-gray-200 overflow-hidden border border-gray-200">
      {children}
    </div>
  );
}

function SectionRow({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-px px-3 py-2">
      {label && <div className="text-gray-500 text-xs uppercase tracking-wide">{label}</div>}
      <div className="break-words text-sm">{children}</div>
    </div>
  );
}

function App() {
  const connection = useConnection();
  const { connect, error } = useConnect();
  const connectors = useConnectors();
  const { disconnect } = useDisconnect();
  // wagmi's wallet client (works for chains registered in the config).
  const { data: walletClient } = useWalletClient();

  // Raw EIP-1193 provider from the connected connector. Prefer this so chain
  // switching and request execution work even when the connected/requested chain
  // is not in the wagmi chain registry. Guarded because not every connector
  // exposes getProvider(); fall back to the wagmi wallet client otherwise.
  const connectedConnector = connection.connector;
  const [walletProvider, setWalletProvider] = React.useState<JsonRpcProvider | null>(null);
  React.useEffect(() => {
    if (!connectedConnector || typeof (connectedConnector as any).getProvider !== "function") {
      setWalletProvider(null);
      return;
    }
    let active = true;
    void (connectedConnector as any)
      .getProvider()
      .then((provider: unknown) => {
        if (active) setWalletProvider(provider as JsonRpcProvider);
      })
      .catch(() => {
        if (active) setWalletProvider(null);
      });
    return () => {
      active = false;
    };
  }, [connectedConnector]);
  const walletRpc: JsonRpcProvider | null =
    walletProvider ?? (walletClient as unknown as JsonRpcProvider) ?? null;

  const [storedRequestId] = useQueryState("id");
  const [completionToken] = useQueryState("token");
  const [queryMethod] = useQueryState("method");
  const [queryChainId] = useQueryState("chainId", parseAsInteger);
  const [queryParams] = useQueryState("params", parseAsUnsafeJson);
  const storedRequestQuery = useQuery({
    queryKey: ["storedRequest", storedRequestId] as const,
    queryFn: async () => {
      const response = await fetch(`/api/requests/${encodeURIComponent(storedRequestId ?? "")}`);
      const body = (await response.json()) as unknown;
      if (!response.ok) {
        const message =
          isJsonObject(body) && typeof body.error === "string" ? body.error : response.statusText;
        throw new Error(message);
      }
      return body as StoredRequest;
    },
    enabled: !!storedRequestId,
  });
  const storedRequest = storedRequestQuery.data ?? null;
  const method = storedRequest?.method ?? queryMethod;
  const requestedChainId = storedRequest?.chainId ?? queryChainId;
  const rawParams = storedRequest?.params ?? queryParams;
  const hasRequestQuery = React.useMemo(() => {
    const searchParams = new URLSearchParams(window.location.search);
    return (
      searchParams.has("id") ||
      searchParams.has("method") ||
      searchParams.has("chainId") ||
      searchParams.has("params")
    );
  }, [storedRequestId, method, requestedChainId, rawParams]);
  const statsQuery = useQuery({
    queryKey: ["stats"] as const,
    queryFn: async () => {
      const response = await fetch("/api/stats");
      const body = (await response.json()) as unknown;
      if (!response.ok) {
        const message =
          isJsonObject(body) && typeof body.error === "string" ? body.error : response.statusText;
        throw new Error(message);
      }
      return body as Stats;
    },
    enabled: !hasRequestQuery,
  });
  const sampleSignPath = React.useMemo(
    () =>
      buildRequestPath({
        method: "personal_sign",
        chainId: 1,
        params: { message: "Hello world" },
      }),
    [],
  );
  const clearSigningSamplePaths = React.useMemo(
    () =>
      clearSigningSamples.map((sample) => ({
        ...sample,
        path: buildRequestPath({
          method: "eth_sendTransaction",
          chainId: 1,
          params: sample.params,
        }),
      })),
    [],
  );
  const connectedAddress = connection.addresses?.[0];
  const built = React.useMemo(
    () => buildRpcParams(method ?? "", rawParams, connectedAddress, requestedChainId ?? undefined),
    [method, rawParams, connectedAddress, requestedChainId],
  );
  const builtOk = built.ok;
  const rpcParams = builtOk ? built.params : null;
  const personalSignPreview = React.useMemo(
    () => (method === "personal_sign" ? getPersonalSignPreview(rawParams) : null),
    [method, rawParams],
  );

  const calldataTargets = React.useMemo(
    () => extractCalldataTargets(method, rpcParams),
    [method, rpcParams],
  );
  const calldataTargetsKey = React.useMemo(
    () =>
      calldataTargets.map((target) => ({
        to: target.to,
        data: target.data,
        from: target.from,
        value: target.value?.toString(),
      })),
    [calldataTargets],
  );

  const [copyStatus, setCopyStatus] = React.useState<string | null>(null);
  const [rawAddressDisplays, setRawAddressDisplays] = React.useState<Set<string>>(() => new Set());

  async function copyToClipboard(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement("textarea");
      el.value = text;
      el.setAttribute("readonly", "true");
      el.style.position = "absolute";
      el.style.left = "-9999px";
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
    }
  }

  const chainIdOk =
    requestedChainId != null && Number.isInteger(requestedChainId) && requestedChainId > 0;

  // Chain info is loaded on demand from the chain API rather than from a static
  // list, so any chain the API knows about is supported.
  const chainInfoQuery = useQuery({
    queryKey: ["chainInfo", requestedChainId] as const,
    queryFn: async () => {
      if (requestedChainId == null) return null;
      const info = await fetchChainInfo(requestedChainId);
      if (!info) throw new Error(`Unknown chainId ${requestedChainId}`);
      return info;
    },
    enabled: chainIdOk,
    staleTime: Infinity,
  });
  const chainInfo = chainInfoQuery.data ?? null;
  const chainInfoUnavailable = chainIdOk && !chainInfoQuery.isLoading && chainInfo == null;

  // Public client for on-chain reads (ABI/token/ENS decoding), built from the
  // API chain info so it works for chains not registered with wagmi.
  const publicClient = React.useMemo(
    () => (chainInfo ? getPublicClient(chainInfo) : undefined),
    [chainInfo],
  );

  const isConnected = connection.status === "connected";
  const isPersonalSignWaitingForWalletAddress =
    method === "personal_sign" &&
    !isConnected &&
    !builtOk &&
    built.error.includes("needs an address");

  const storedRequestError = storedRequestQuery.error?.message ?? null;
  const isStoredRequestLoading = Boolean(storedRequestId && storedRequestQuery.isLoading);
  const connectedAddressMismatch =
    storedRequest?.address && connectedAddress
      ? storedRequest.address.toLowerCase() !== connectedAddress.toLowerCase()
      : false;
  const missingCompletionToken = Boolean(
    storedRequest && storedRequest.status === "pending" && !completionToken,
  );
  const requestError = isStoredRequestLoading
    ? null
    : storedRequestError
      ? `Could not load stored request: ${storedRequestError}`
      : !chainIdOk
        ? "Missing or invalid `chainId` query param (expected integer chain id, e.g. 1, 11155111)."
        : chainInfoUnavailable
          ? `Unsupported or unknown chainId ${requestedChainId}.`
          : connectedAddressMismatch
            ? `This request is for ${storedRequest?.address}, but you connected ${connectedAddress}.`
            : missingCompletionToken
              ? "Missing completion token for this stored request. Use the full approval URL returned by the API."
              : builtOk
                ? null
                : isPersonalSignWaitingForWalletAddress
                  ? null
                  : built.error;

  const needsChainSwitch =
    isConnected &&
    requestedChainId != null &&
    connection.chainId != null &&
    connection.chainId !== requestedChainId;

  const chainSwitchMutation = useMutation({
    mutationFn: async () => {
      if (!walletRpc || !chainInfo) throw new Error("Missing wallet client or chain info");
      await switchToChain(walletRpc, chainInfo);
    },
  });
  const isSwitchingChain = chainSwitchMutation.isPending;
  const chainSwitchError = chainSwitchMutation.error
    ? chainSwitchMutation.error instanceof Error
      ? chainSwitchMutation.error.message
      : String(chainSwitchMutation.error)
    : null;

  const lastAutoSwitchKeyRef = React.useRef<string | null>(null);

  // Auto-switch to the requested chain once per (address, chainId), but only once
  // the wallet client and chain info are both ready (so it waits for the wallet
  // client to hydrate and retries when it becomes available). The guard is *not*
  // re-armed when the wallet briefly reports the target chainId: on chains unknown
  // to wagmi/the wallet the reported chainId can oscillate, which otherwise
  // re-triggers the switch in a loop and glitches the UI. Use the manual
  // "Switch to <chain>" button to retry after a failure.
  // biome-ignore lint/correctness/useExhaustiveDependencies: auto-switch once per (address, chainId)
  React.useEffect(() => {
    if (!isConnected) return;
    if (!chainInfo) return;
    if (!connectedAddress) return;
    if (!walletRpc) return;
    if (requestedChainId == null) return;
    if (connection.chainId === requestedChainId) return;

    const key = `${connectedAddress}:${requestedChainId}`;
    if (lastAutoSwitchKeyRef.current === key) return;
    lastAutoSwitchKeyRef.current = key;

    chainSwitchMutation.mutate();
  }, [chainInfo, connectedAddress, connection.chainId, isConnected, requestedChainId, walletRpc]);

  const canOpenRequest =
    connection.status === "connected" &&
    walletRpc != null &&
    builtOk &&
    chainInfo != null &&
    !isStoredRequestLoading &&
    !storedRequestError &&
    !connectedAddressMismatch &&
    !missingCompletionToken &&
    (!storedRequest || storedRequest.status === "pending") &&
    !needsChainSwitch &&
    !isSwitchingChain;

  const { data: decodedCalls = null, isLoading: isDecoding } = useQuery({
    queryKey: ["decodedCalls", method, requestedChainId, calldataTargetsKey] as const,
    queryFn: async () => {
      if (!publicClient) throw new Error("No public client");

      // Prefer Sourcify v2 for ABI and contract-name metadata.
      const abiLoader = createSourcifyV2AbiLoader(requestedChainId ?? 1);

      const signatureLookup = new whatsabi.loaders.OpenChainSignatureLookup();
      const clearSigningIndex = await getClearSigningRegistryIndex();
      const resolveToken = async (_chainId: number, address: string) => {
        if (!isAddress(address)) return null;

        try {
          const [symbol, name, decimals] = await Promise.all([
            publicClient.readContract({
              address,
              abi: erc20Abi,
              functionName: "symbol",
            }),
            publicClient.readContract({
              address,
              abi: erc20Abi,
              functionName: "name",
            }),
            publicClient.readContract({
              address,
              abi: erc20Abi,
              functionName: "decimals",
            }),
          ]);

          if (
            typeof symbol !== "string" ||
            typeof name !== "string" ||
            typeof decimals !== "number"
          ) {
            return null;
          }

          return { symbol, name, decimals };
        } catch {
          return null;
        }
      };
      const externalDataProvider: ExternalDataProvider = {
        resolveEnsName: async (address) => {
          if (!isAddress(address)) return null;

          try {
            const name = await ensClient.getEnsName({ address });
            return name ? { name, typeMatch: true } : null;
          } catch {
            return null;
          }
        },
        resolveToken,
        resolveChainInfo: async (chainId) => {
          const found = chainInfo?.chainId === chainId ? chainInfo : null;
          return found
            ? {
                name: found.name,
                nativeCurrency: found.nativeCurrency ?? {
                  name: found.name,
                  symbol: found.shortName.toUpperCase(),
                  decimals: 18,
                },
              }
            : null;
        },
      };

      return Promise.all(
        calldataTargets.map(async ({ to, data, from, value }): Promise<DecodedCall> => {
          const selector = data.slice(0, 10);
          let clearSigning: DisplayModel | undefined;
          let clearSigningTokenLabel: string | undefined;

          try {
            const token = await resolveToken(requestedChainId ?? 1, to);
            clearSigningTokenLabel = token?.symbol || token?.name;
            const trustedTokens: TrustedTokens | undefined = token
              ? { [requestedChainId ?? 1]: { [to.toLowerCase()]: "erc20" } }
              : undefined;
            const model = await formatClearSigning(
              {
                chainId: requestedChainId ?? 1,
                to,
                data,
                from,
                value,
              },
              {
                descriptorResolverOptions: {
                  type: "github",
                  index: clearSigningIndex,
                  trustedTokens,
                },
                externalDataProvider,
              },
            );
            if (hasClearSigningDisplay(model)) clearSigning = model;
          } catch {
            // Clear signing is an enhancement; keep the manual calldata decoder as fallback.
          }

          try {
            const r = await whatsabi.autoload(to, {
              provider: publicClient,
              followProxies: true,
              loadContractResult: true,
              abiLoader,
            });

            if (!r.abi) {
              if (clearSigning) {
                return {
                  ok: true,
                  to,
                  data,
                  decoded: { functionName: "", args: [], inputs: [] },
                  contractName: clearSigning.metadata?.contractName,
                  tokenLabel: clearSigningTokenLabel,
                  clearSigning,
                };
              }

              const possibleSignatures = await signatureLookup.loadFunctions(selector);
              return {
                ok: false,
                to,
                data,
                error: "ABI not found",
                selector,
                possibleSignatures: possibleSignatures.slice(0, 5),
              };
            }

            const decodedFn = decodeFunctionData({
              abi: r.abi as Abi,
              data,
            });

            const toAbiInput = (inp: any): AbiInput => {
              const out: AbiInput = {
                name: typeof inp?.name === "string" ? inp.name : undefined,
                type: typeof inp?.type === "string" ? inp.type : undefined,
                internalType: typeof inp?.internalType === "string" ? inp.internalType : undefined,
              };
              if (Array.isArray(inp?.components)) {
                out.components = inp.components.map(toAbiInput);
              }
              return out;
            };

            let inputs: AbiInput[] | undefined;
            try {
              const abiArray = r.abi as unknown as Array<any>;
              const candidates = abiArray.filter(
                (item) => item?.type === "function" && item?.name === decodedFn.functionName,
              );
              const argCount = Array.isArray(decodedFn.args) ? decodedFn.args.length : 0;
              const exact = candidates.find((item) => (item?.inputs?.length || 0) === argCount);
              const fnItem = exact || candidates[0];
              if (fnItem?.inputs && Array.isArray(fnItem.inputs)) {
                inputs = fnItem.inputs.map(toAbiInput);
              }
            } catch {
              // ignore
            }

            let tokenLabel: string | undefined;
            if (isAddress(to)) {
              try {
                const [symbol, name] = await Promise.all([
                  publicClient.readContract({
                    address: to,
                    abi: erc20Abi,
                    functionName: "symbol",
                  }),
                  publicClient.readContract({
                    address: to,
                    abi: erc20Abi,
                    functionName: "name",
                  }),
                ]);
                tokenLabel =
                  typeof symbol === "string" && symbol.length > 0
                    ? symbol
                    : typeof name === "string" && name.length > 0
                      ? name
                      : undefined;
              } catch {
                // Not every decoded target is an ERC-20.
              }
            }

            return {
              ok: true,
              to,
              data,
              decoded: {
                functionName: decodedFn.functionName,
                args: decodedFn.args as unknown,
                inputs,
              },
              resolvedAddress:
                typeof (r as unknown as { address?: unknown }).address === "string"
                  ? ((r as unknown as { address: string }).address as string)
                  : undefined,
              contractName:
                typeof r.contractResult?.name === "string" && r.contractResult.name.length > 0
                  ? r.contractResult.name
                  : typeof (r as unknown as { name?: unknown }).name === "string"
                    ? ((r as unknown as { name: string }).name as string)
                    : undefined,
              tokenLabel,
              clearSigning,
            };
          } catch (e) {
            if (clearSigning) {
              return {
                ok: true,
                to,
                data,
                decoded: { functionName: "", args: [], inputs: [] },
                contractName: clearSigning.metadata?.contractName,
                tokenLabel: clearSigningTokenLabel,
                clearSigning,
              };
            }

            const message = e instanceof Error ? e.message : String(e);
            let possibleSignatures: string[] | undefined;
            try {
              possibleSignatures = (await signatureLookup.loadFunctions(selector)).slice(0, 5);
            } catch {
              // ignore
            }
            return {
              ok: false,
              to,
              data,
              error: message,
              selector,
              possibleSignatures,
            };
          }
        }),
      );
    },
    enabled:
      chainInfo != null && builtOk && !!method && !!publicClient && calldataTargets.length > 0,
  });

  // EIP-7871 `wallet_sign` requests carry EIP-712 typed data (type `0x01`) that
  // we clear-sign via formatTypedData (rather than calldata decoding). Source the
  // value from the built params so any 0xaaaa… sentinel is already replaced with
  // the connected account before we resolve the "From" field.
  const walletTypedData = React.useMemo(() => {
    if (method !== "wallet_sign") return null;
    const parsed = parseWalletSignTypedData(rpcParams);
    if (!parsed) return null;
    return { ...parsed, account: connectedAddress } as TypedData;
  }, [method, connectedAddress, rpcParams]);
  const walletTypedDataKey = React.useMemo(
    () =>
      walletTypedData
        ? JSON.stringify({
            domain: walletTypedData.domain,
            types: walletTypedData.types,
            primaryType: walletTypedData.primaryType,
            message: walletTypedData.message,
          })
        : null,
    [walletTypedData],
  );
  const { data: walletTypedDataDisplay = null, isLoading: isWalletTypedDataDecoding } = useQuery({
    queryKey: ["walletTypedData", requestedChainId, walletTypedDataKey] as const,
    queryFn: async () => {
      if (!publicClient) throw new Error("No public client");
      if (!walletTypedData) throw new Error("No typed data to display");
      const index = await getClearSigningRegistryIndex();
      const resolveToken = async (_chainId: number, address: string) => {
        if (!isAddress(address)) return null;

        try {
          const [symbol, name, decimals] = await Promise.all([
            publicClient.readContract({
              address,
              abi: erc20Abi,
              functionName: "symbol",
            }),
            publicClient.readContract({
              address,
              abi: erc20Abi,
              functionName: "name",
            }),
            publicClient.readContract({
              address,
              abi: erc20Abi,
              functionName: "decimals",
            }),
          ]);

          if (
            typeof symbol !== "string" ||
            typeof name !== "string" ||
            typeof decimals !== "number"
          ) {
            return null;
          }

          return { symbol, name, decimals };
        } catch {
          return null;
        }
      };
      const externalDataProvider: ExternalDataProvider = {
        resolveEnsName: async (address) => {
          if (!isAddress(address)) return null;

          try {
            const name = await ensClient.getEnsName({ address });
            return name ? { name, typeMatch: true } : null;
          } catch {
            return null;
          }
        },
        resolveToken,
        resolveChainInfo: async (chainId) => {
          const found = chainInfo?.chainId === chainId ? chainInfo : null;
          return found
            ? {
                name: found.name,
                nativeCurrency: found.nativeCurrency ?? {
                  name: found.name,
                  symbol: found.shortName.toUpperCase(),
                  decimals: 18,
                },
              }
            : null;
        },
      };

      return formatTypedData(walletTypedData, {
        descriptorResolverOptions: {
          type: "github",
          index,
        },
        externalDataProvider,
      });
    },
    enabled: !!walletTypedData && !!publicClient && chainInfo != null,
  });

  const simulationRequest = React.useMemo(
    () => getSimulationRequest({ method, params: rpcParams }),
    [method, rpcParams],
  );
  const simulationQuery = useQuery({
    queryKey: ["simulation", requestedChainId, safeJsonStringify(simulationRequest)] as const,
    queryFn: async () => {
      if (!publicClient || !simulationRequest) throw new Error("Nothing to simulate");
      const simulate = (traceAssetChanges: boolean) =>
        publicClient.simulateCalls({
          account: simulationRequest.account,
          calls: simulationRequest.calls,
          traceAssetChanges,
        });
      // Token tracing needs eth_createAccessList, which some upstream RPCs
      // don't serve. Fall back to an untraced run and say tokens are missing.
      const tracedSimulation = simulate(true).then(
        (simulation) => ({ simulation, tokenTraceError: null as string | null }),
        async (error: unknown) => ({
          simulation: await simulate(false),
          tokenTraceError: formatWalletError(error),
        }),
      );
      const [{ simulation, tokenTraceError }, nativeDiff] = await Promise.all([
        tracedSimulation,
        simulateNativeBalanceChange({ client: publicClient, request: simulationRequest }),
      ]);
      const nativeCurrency = chainInfo?.nativeCurrency;
      const tokenChanges = simulation.assetChanges
        .filter((change) => change.token.address.toLowerCase() !== ethAddress)
        .map((change) => ({
          address: change.token.address,
          symbol: change.token.symbol,
          decimals: change.token.decimals,
          diff: change.value.diff,
        }));
      const balanceChanges = [
        {
          address: ethAddress,
          symbol: nativeCurrency?.symbol ?? "ETH",
          decimals: nativeCurrency?.decimals ?? 18,
          diff: nativeDiff,
        },
        ...tokenChanges,
      ].filter((change) => change.diff !== 0n);
      return { results: simulation.results, balanceChanges, tokenTraceError };
    },
    enabled: !!publicClient && !!simulationRequest,
    retry: false,
  });

  const executionMutation = useMutation({
    mutationFn: async () => {
      if (!walletRpc || !method || !built.ok) {
        throw new Error("Missing wallet client or method");
      }

      try {
        // Some wallets don't implement `wallet_sign` (ERC-7871) yet. When the
        // wallet reports the method as unsupported, fall back to the classic
        // personal_sign / eth_signTypedData_v4 request signed by the connected
        // account (which is required to connect before execution).
        const executed = await executeWalletRequest(
          walletRpc,
          { method, params: built.params },
          connectedAddress,
        );
        // Fallback produces a bare classic signature; wrap it to the EIP-7871
        // SignResult shape so consumers always get `{ signature }`.
        const response =
          executed.usedWalletSignFallback && typeof executed.value === "string"
            ? wrapWalletSignFallbackResult(
                executed.value,
                parseWalletSignCall(built.params),
                connectedAddress,
              )
            : executed.value;

        if (storedRequestId && completionToken) {
          const completeResponse = await fetch(
            `/api/requests/${encodeURIComponent(storedRequestId)}/complete`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                completionToken,
                address: connectedAddress,
                result: response,
                resultType: typeof response === "string" ? "string" : "json",
              }),
            },
          );
          if (!completeResponse.ok) {
            const body = (await completeResponse.json().catch(() => null)) as unknown;
            const message =
              isJsonObject(body) && typeof body.error === "string"
                ? body.error
                : completeResponse.statusText;
            throw new Error(`Request completed, but result storage failed: ${message}`);
          }
          await storedRequestQuery.refetch();
        }

        return response;
      } catch (err) {
        // Failed wallet responses are not persisted to the stored request; the
        // request stays pending so a retry still works. Errors are only shown locally.
        throw new Error(formatWalletError(err));
      }
    },
  });

  const result =
    executionMutation.data ?? (storedRequest?.status === "completed" ? storedRequest.result : null);
  const executionError =
    executionMutation.error?.message ??
    (storedRequest?.status === "failed" ? storedRequest.error : null);
  const isExecuting = executionMutation.isPending;

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset state when inputs change
  React.useEffect(() => {
    executionMutation.reset();
    setCopyStatus(null);
  }, [method, rawParams, requestedChainId, storedRequestId]);

  const requestParamsPreview = React.useMemo(() => {
    if (requestError) return null;
    return safeJsonStringify(rpcParams, 2);
  }, [rpcParams, requestError]);

  const responseText = React.useMemo(() => {
    if (result == null) return "";
    return typeof result === "string" ? result : safeJsonStringify(result, 2);
  }, [result]);
  const unavailableRequestMessage = React.useMemo(() => {
    if (isStoredRequestLoading) return "Loading stored request.";
    if (storedRequest && storedRequest.status !== "pending") {
      return null;
    }
    if (!isConnected) return "Connect your wallet above to open this request.";
    if (needsChainSwitch) return `Switch to chainId ${requestedChainId} to continue.`;
    if (requestError) return null;
    if (!walletRpc) return "Connecting to your wallet…";
    return "Waiting until this request is ready.";
  }, [
    isConnected,
    isStoredRequestLoading,
    needsChainSwitch,
    requestError,
    requestedChainId,
    storedRequest,
    walletRpc,
  ]);

  const decodedOkCalls = React.useMemo(
    () => (decodedCalls?.filter((c) => c.ok) ?? []) as Array<Extract<DecodedCall, { ok: true }>>,
    [decodedCalls],
  );
  const requestAddresses = React.useMemo(() => {
    const out = new Set<string>();
    collectAddresses(rawParams, out);
    collectAddresses(rpcParams, out);
    return [...out].sort();
  }, [rawParams, rpcParams]);
  const decodedAddresses = React.useMemo(() => {
    const out = new Set<string>();
    for (const call of decodedOkCalls) {
      collectAddresses(call.to, out);
      collectAddresses(call.decoded.args, out);
    }
    return [...out].sort();
  }, [decodedOkCalls]);
  const displayAddresses = React.useMemo(() => {
    const out = new Set<string>();
    for (const address of requestAddresses) out.add(address.toLowerCase());
    for (const address of decodedAddresses) out.add(address.toLowerCase());
    if (walletTypedData) collectAddresses(walletTypedData.message, out);
    return [...out].sort();
  }, [decodedAddresses, requestAddresses, walletTypedData]);
  const { data: ensLabels = {} } = useQuery({
    queryKey: ["ensLabels", displayAddresses] as const,
    queryFn: async () => {
      const entries = await Promise.all(
        displayAddresses.map(async (address) => {
          try {
            const name = await ensClient.getEnsName({ address: address as `0x${string}` });
            return name ? [address, name] : null;
          } catch {
            return null;
          }
        }),
      );

      return Object.fromEntries(entries.filter((entry) => entry != null)) as Record<string, string>;
    },
    enabled: displayAddresses.length > 0,
  });
  const strippedTypedDataDisplay =
    walletTypedDataDisplay && hasClearSigningDisplay(walletTypedDataDisplay)
      ? walletTypedDataDisplay
      : null;
  const hasSuccessfulDecoding = decodedOkCalls.length > 0 || strippedTypedDataDisplay != null;
  const [requestPreviewMode, setRequestPreviewMode] = React.useState<"decoded" | "raw">("raw");
  const hadDecodedRef = React.useRef(false);

  // Default to Decoded when it becomes available for a request.
  React.useEffect(() => {
    if (!hadDecodedRef.current && hasSuccessfulDecoding) {
      setRequestPreviewMode("decoded");
    }
    hadDecodedRef.current = hasSuccessfulDecoding;
  }, [hasSuccessfulDecoding]);

  // If the decoded view disappears, fall back to Raw.
  React.useEffect(() => {
    if (requestPreviewMode === "decoded" && !hasSuccessfulDecoding) {
      setRequestPreviewMode("raw");
    }
  }, [hasSuccessfulDecoding, requestPreviewMode]);

  function renderPreviewModeControl() {
    if (hasSuccessfulDecoding) {
      return (
        <span className="inline-flex gap-3">
          <label className="inline-flex items-center gap-1">
            <input
              type="radio"
              name="requestPreviewMode"
              value="raw"
              checked={requestPreviewMode === "raw"}
              onChange={() => setRequestPreviewMode("raw")}
            />
            Raw
          </label>
          <label className="inline-flex items-center gap-1">
            <input
              type="radio"
              name="requestPreviewMode"
              value="decoded"
              checked={requestPreviewMode === "decoded"}
              onChange={() => setRequestPreviewMode("decoded")}
            />
            Decoded
          </label>
        </span>
      );
    }

    if (calldataTargets.length > 0 || (walletTypedData && !hasSuccessfulDecoding)) {
      return (
        <span className="text-gray-500">
          {isDecoding || isWalletTypedDataDecoding ? "Decoding" : "Raw"}
        </span>
      );
    }

    return null;
  }

  function getKnownAddressLabel(address: string) {
    const match = decodedOkCalls.find((call) => call.to.toLowerCase() === address.toLowerCase());
    return match?.tokenLabel || ensLabels[address.toLowerCase()] || match?.contractName;
  }

  function getAddressExplorerUrl(_address: string) {
    // The chain API does not expose block explorer URLs, so no explorer links.
    return null;
  }

  function renderAddressValue(address: string, label?: string) {
    const explorerUrl = getAddressExplorerUrl(address);
    const addressKey = address.toLowerCase();
    const canToggleRawAddress = Boolean(label && label !== address);
    const showRawAddress = rawAddressDisplays.has(addressKey) || !canToggleRawAddress;

    return (
      <span className="inline-flex items-center gap-1">
        <img
          src={blo(address as `0x${string}`, 16)}
          alt=""
          width={16}
          height={16}
          style={{ display: "inline-block", verticalAlign: "-0.15em" }}
        />
        <button
          type="button"
          className="cursor-pointer border-0 bg-transparent p-0 underline decoration-dotted underline-offset-2"
          title={canToggleRawAddress ? `Show ${showRawAddress ? label : address}` : address}
          onClick={() => {
            if (!canToggleRawAddress) return;
            setRawAddressDisplays((current) => {
              const next = new Set(current);
              if (next.has(addressKey)) {
                next.delete(addressKey);
              } else {
                next.add(addressKey);
              }
              return next;
            });
          }}
        >
          {showRawAddress ? address : label}
        </button>
        {explorerUrl && (
          <a
            href={explorerUrl}
            target="_blank"
            rel="noreferrer"
            title={`Open ${address} in block explorer`}
            className="no-underline"
            onClick={(event) => event.stopPropagation()}
          >
            ↗
          </a>
        )}
      </span>
    );
  }

  function renderRpcPrimitiveValue(value: unknown) {
    if (typeof value === "string" && isAddress(value)) {
      return renderAddressValue(value, getKnownAddressLabel(value));
    }

    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }

    if (value == null) return "null";

    return safeJsonStringify(value, 2);
  }

  function renderTransactionValue(value: unknown) {
    const amount = parseOptionalBigInt(value);
    if (amount == null || amount < 0n || !chainInfo) return renderRpcPrimitiveValue(value);

    const { decimals = 18, symbol = chainInfo.shortName.toUpperCase() } =
      chainInfo.nativeCurrency ?? {};
    return `${formatUnits(amount, decimals)} ${symbol}`;
  }

  function renderTransactionParameters(tx: Record<string, unknown>) {
    const entries = [
      ["From", tx.from],
      ["To", tx.to],
      ["Value", tx.value ?? "0x0"],
      ["Data", tx.data ?? tx.input],
    ].filter((entry): entry is [string, unknown] => entry[1] !== undefined);

    return (
      <SectionList>
        {entries.map(([label, value]) => (
          <SectionRow key={label} label={label}>
            {label === "Data" && typeof value === "string" ? (
              <ExpandableCalldata value={value} />
            ) : label === "Value" ? (
              renderTransactionValue(value)
            ) : (
              renderRpcPrimitiveValue(value)
            )}
          </SectionRow>
        ))}
      </SectionList>
    );
  }

  function renderStructuredParameters() {
    const firstParam = rpcParams?.[0];
    if (!isJsonObject(firstParam)) return null;

    if (method === "eth_sendTransaction") {
      return renderTransactionParameters(firstParam);
    }

    if (method === "wallet_sendCalls" && Array.isArray(firstParam.calls)) {
      return (
        <div className="space-y-4">
          {typeof firstParam.from === "string" && (
            <SectionList>
              <SectionRow label="From">{renderRpcPrimitiveValue(firstParam.from)}</SectionRow>
            </SectionList>
          )}
          <ol className="list-decimal space-y-4 pl-5">
            {firstParam.calls.map((call, index) => (
              <li key={`${index}:${safeJsonStringify(call)}`} className="space-y-2">
                {isJsonObject(call)
                  ? renderTransactionParameters(call)
                  : renderRpcPrimitiveValue(call)}
              </li>
            ))}
          </ol>
        </div>
      );
    }

    return null;
  }

  function renderInlineDecodedArg(value: unknown, input: AbiInput | undefined, depth = 0) {
    const type = formatAbiType(input);
    const rawType = input?.type;
    const indent = "  ".repeat(depth);
    const nextIndent = "  ".repeat(depth + 1);

    const components = input?.components;
    const isTuple = typeof rawType === "string" && rawType.startsWith("tuple");
    const isStructured = (v: unknown) => Array.isArray(v) || isJsonObject(v);

    // Render arrays and objects from their runtime shape so any structured
    // decoded value (tuples/structs, arrays of structs, nested combinations)
    // renders recursively and never collapses to "[object Object]". ABI
    // components are used only to add type names and field labels when known.
    if (Array.isArray(value)) {
      // Plain arrays of scalars keep the compact inline form.
      if (!value.some(isStructured)) {
        return (
          <>
            {type} [
            {value.map((item, idx) => (
              <React.Fragment key={`${idx}:${safeJsonStringify(item)}`}>
                {idx > 0 ? ", " : ""}
                {String(item)}
              </React.Fragment>
            ))}
            ]
          </>
        );
      }

      const elementInput = isTuple && components ? { ...input, type: "tuple" } : undefined;
      return (
        <>
          {type} [
          {value.map((item, idx) => (
            <React.Fragment key={`${idx}:${safeJsonStringify(item)}`}>
              {`\n${nextIndent}`}
              {isStructured(item)
                ? renderInlineDecodedArg(item, elementInput, depth + 1)
                : String(item)}
              {idx < value.length - 1 ? "," : ""}
            </React.Fragment>
          ))}
          {`\n${indent}`}]
        </>
      );
    }

    if (isJsonObject(value)) {
      const fields = components
        ? components.map((component, idx) => ({
            key: component.name ?? String(idx),
            label: component.name,
            input: component,
          }))
        : Object.keys(value).map((key) => ({ key, label: key, input: undefined }));

      return (
        <>
          {type} {"{"}
          {fields.map((field, idx) => (
            <React.Fragment key={`${idx}:${field.key}`}>
              {`\n${nextIndent}`}
              {field.label ? `${field.label}: ` : ""}
              {renderInlineDecodedArg(value[field.key], field.input, depth + 1)}
              {idx < fields.length - 1 ? "," : ""}
            </React.Fragment>
          ))}
          {`\n${indent}`}
          {"}"}
        </>
      );
    }

    // Plain integers stay plain; only values large enough to plausibly be
    // 18-decimal amounts get a scaled hint, since the ABI doesn't say which.
    const maybeUint256 = input?.type === "uint256" ? parseOptionalBigInt(value) : undefined;
    const formatted =
      maybeUint256 != null
        ? maybeUint256 >= 10n ** 15n
          ? `${maybeUint256.toString()} (${formatBase18Significant(maybeUint256)})`
          : maybeUint256.toString()
        : typeof value === "bigint"
          ? value.toString()
          : String(value);

    return (
      <>
        {type}{" "}
        {typeof value === "string" && isAddress(value)
          ? renderAddressValue(value, getKnownAddressLabel(value))
          : formatted}
      </>
    );
  }

  function renderSimulation() {
    if (method !== "eth_sendTransaction" && method !== "wallet_sendCalls") return null;

    let body: React.ReactNode;
    if (!simulationRequest) {
      body = <div className="text-gray-500">Connect a wallet to simulate this request.</div>;
    } else if (simulationQuery.isLoading) {
      body = <div className="text-gray-500">Simulating</div>;
    } else if (simulationQuery.error) {
      body = (
        <div className={alertClass(true)}>
          <div>Simulation failed</div>
          <div className="mt-1 whitespace-pre-wrap">{getRevertReason(simulationQuery.error)}</div>
        </div>
      );
    } else if (simulationQuery.data) {
      const { results, balanceChanges: changes, tokenTraceError } = simulationQuery.data;
      const totalGas = results.reduce((sum, r) => sum + r.gasUsed, 0n);
      body = (
        <SectionList>
          {results.map((r, idx) => (
            <SectionRow
              // biome-ignore lint/suspicious/noArrayIndexKey: results are positional
              key={idx}
              label={results.length > 1 ? `Call ${idx + 1}` : "Result"}
            >
              {r.status === "success" ? (
                <>Success, {r.gasUsed.toLocaleString()} gas</>
              ) : (
                <span className="text-red-700">Reverts: {getRevertReason(r.error)}</span>
              )}
            </SectionRow>
          ))}
          {results.length > 1 && (
            <SectionRow label="Total gas">{totalGas.toLocaleString()}</SectionRow>
          )}
          <SectionRow label="Balance changes">
            {changes.length === 0 ? (
              <span className="text-gray-500">None</span>
            ) : (
              changes.map((change) => (
                <div key={change.address}>
                  {change.diff > 0n ? "+" : ""}
                  {formatUnits(change.diff, change.decimals ?? 0)}{" "}
                  {change.symbol ??
                    renderAddressValue(change.address, getKnownAddressLabel(change.address))}
                </div>
              ))
            )}
            {tokenTraceError && (
              <div className="text-gray-500">
                Token balance changes unavailable: {tokenTraceError}
              </div>
            )}
          </SectionRow>
        </SectionList>
      );
    } else {
      body = <div className="text-gray-500">Loading network details</div>;
    }

    return (
      <>
        <h3>Simulation</h3>
        {body}
      </>
    );
  }

  function renderClearSigningIntent(model: DisplayModel) {
    if (model.interpolatedIntent) return model.interpolatedIntent;
    if (typeof model.intent === "string") return model.intent;
    if (model.intent && typeof model.intent === "object") {
      return Object.entries(model.intent)
        .map(([key, value]) => `${key}: ${value}`)
        .join("\n");
    }
    return null;
  }

  function renderClearSigningFieldValue(field: DisplayField) {
    const rawAddress = field.rawAddress;
    const value = rawAddress && isAddress(rawAddress) ? rawAddress : field.value;

    if (field.format === "date") {
      const relative = formatRelativeTime(value);
      return (
        <span>
          {value}
          {relative ? ` (${relative})` : ""}
        </span>
      );
    }

    return isAddress(value) ? renderAddressValue(value, field.value) : value;
  }

  // Show a field warning unless it's the noise-y "could not resolve the address
  // name" note that appears whenever no name is on-chain for a plain address.
  function renderFieldWarning(field: DisplayField | DisplayFieldGroup) {
    const warning = field.warning;
    if (!warning || warning.code === "UNKNOWN_ADDRESS") return null;
    return <div className="text-gray-500">{warning.message}</div>;
  }

  function renderClearSigningField(field: DisplayField | DisplayFieldGroup, key: string) {
    if (isFieldGroup(field)) {
      return (
        <div key={key} className="space-y-2 px-3 py-2">
          {field.label && (
            <div className="text-gray-500 text-xs uppercase tracking-wide">{field.label}</div>
          )}
          <SectionList>
            {field.fields.map((item, idx) => renderClearSigningField(item, `${key}:${idx}`))}
          </SectionList>
          {renderFieldWarning(field)}
        </div>
      );
    }

    return (
      <SectionRow key={key} label={field.label}>
        {renderClearSigningFieldValue(field)}
        {field.embeddedCalldata && (
          <div className="mt-2">
            {renderClearSigningModel(
              field.embeddedCalldata.display,
              field.embeddedCalldata.callee,
              false,
              field.embeddedCalldata.callee,
            )}
          </div>
        )}
        {renderFieldWarning(field)}
      </SectionRow>
    );
  }

  function renderClearSigningModel(
    model: DisplayModel,
    fallbackContractName?: string,
    indented = false,
    contractAddress?: string,
    hideContract = false,
  ) {
    const contractName = model.metadata?.contractName || fallbackContractName || "Contract";
    const contractUrl = model.metadata?.info?.url;
    const intent = renderClearSigningIntent(model);

    return (
      <div className={`space-y-3${indented ? " pl-4" : ""}`}>
        <SectionList>
          {!hideContract && (
            <SectionRow label="Contract">
              {contractAddress && isAddress(contractAddress) ? (
                renderAddressValue(contractAddress, contractName)
              ) : contractUrl ? (
                <a href={contractUrl} target="_blank" rel="noreferrer">
                  {contractName}
                </a>
              ) : (
                <span>{contractName}</span>
              )}
            </SectionRow>
          )}
          {intent && (
            <SectionRow label="Intent">
              <div className="whitespace-pre-wrap break-words">{intent}</div>
            </SectionRow>
          )}
          {model.fields &&
            model.fields.length > 0 &&
            model.fields.map((field, idx) => renderClearSigningField(field, String(idx)))}
        </SectionList>
        {model.warnings
          ?.filter((warning) => warning.code !== "UNKNOWN_ADDRESS")
          .map((warning, idx) => (
            <div key={`${warning.code}:${idx}`} className="text-gray-500">
              {warning.message}
            </div>
          ))}
      </div>
    );
  }

  function renderManualDecodedCall(
    call: Extract<DecodedCall, { ok: true }>,
    argIndentDepth: number,
  ) {
    const args = Array.isArray(call.decoded.args) ? (call.decoded.args as unknown[]) : [];
    const inputs = call.decoded.inputs ?? [];

    return (
      <div className="space-y-2">
        <SectionList>
          <SectionRow label="Function">{call.decoded.functionName}</SectionRow>
          {args.length > 0 && (
            <SectionRow label={`Arguments (${args.length})`}>
              <div className="space-y-2">
                {args.map((arg, idx) => (
                  <div key={`${idx}:${safeJsonStringify(arg)}`} className="space-y-px">
                    <div className="text-gray-500 text-xs">
                      {inputs[idx]?.name || `Arg ${idx + 1}`}
                    </div>
                    <div className="break-words">
                      {renderInlineDecodedArg(arg, inputs[idx], argIndentDepth)}
                    </div>
                  </div>
                ))}
              </div>
            </SectionRow>
          )}
        </SectionList>
      </div>
    );
  }

  function renderDecodedCallListItem(call: DecodedCall, i: number) {
    const to = call.to;
    const contractLabel =
      call.ok && call.clearSigning?.metadata?.contractName
        ? call.clearSigning.metadata.contractName
        : call.ok
          ? call.contractName || call.tokenLabel || call.to
          : to;

    return (
      <li key={`${to ?? "unknown"}:${call.data ?? ""}:${i}`} className="space-y-2">
        <div>
          {`Call ${i + 1}`}
          {to && isAddress(to) && (
            <>
              {" to "}
              {renderAddressValue(to, contractLabel)}
            </>
          )}
        </div>
        <div className="pl-4">
          {call.ok && call.clearSigning ? (
            renderClearSigningModel(
              call.clearSigning,
              call.contractName || call.tokenLabel || call.to,
              false,
              call.to,
              true,
            )
          ) : call.ok ? (
            renderManualDecodedCall(call, 1)
          ) : (
            <SectionList>
              <SectionRow label="Decoding">
                <div>{call.error}</div>
                {call.possibleSignatures && call.possibleSignatures.length > 0 && (
                  <div className="text-gray-500">
                    Possible signatures: {call.possibleSignatures.join(", ")}
                  </div>
                )}
              </SectionRow>
            </SectionList>
          )}
        </div>
      </li>
    );
  }

  function renderDecodedParameters() {
    if (method === "wallet_sign" && walletTypedData && strippedTypedDataDisplay) {
      const verifyingContract = walletTypedData.domain?.verifyingContract;
      const contractAddress =
        typeof verifyingContract === "string" && isAddress(verifyingContract)
          ? verifyingContract
          : undefined;
      const contractName =
        typeof walletTypedData.domain?.name === "string"
          ? walletTypedData.domain.name
          : "Signed message";

      return (
        <div className="space-y-2">
          {renderClearSigningModel(strippedTypedDataDisplay, contractName, false, contractAddress)}
        </div>
      );
    }

    const clearSigningCalls = decodedOkCalls.filter((call) => call.clearSigning);

    if (method === "wallet_sendCalls" && decodedCalls && clearSigningCalls.length > 0) {
      if (decodedCalls.length > 1) {
        return (
          <ul className="list-disc space-y-5 pl-5">
            {decodedCalls.map((call, i) => renderDecodedCallListItem(call, i))}
          </ul>
        );
      }
    }

    if (clearSigningCalls.length > 0 && clearSigningCalls.length === decodedOkCalls.length) {
      if (clearSigningCalls.length > 1) {
        return (
          <ul className="list-disc space-y-5 pl-5">
            {clearSigningCalls.map((call, i) => renderDecodedCallListItem(call, i))}
          </ul>
        );
      }

      return (
        <div className="space-y-5">
          {clearSigningCalls.map((call, i) => (
            <div key={`${call.to}:${call.data}:${i}`} className="space-y-2">
              {renderClearSigningModel(
                call.clearSigning!,
                call.contractName || call.tokenLabel || call.to,
                false,
                call.to,
              )}
            </div>
          ))}
        </div>
      );
    }

    if (method === "wallet_sendCalls") {
      return (
        <pre className="whitespace-pre-wrap break-words">
          <div>{"["}</div>
          <div>{"  {"}</div>
          <div>{`    "calls": [`}</div>
          {decodedOkCalls.map((call, i) => {
            const args = Array.isArray(call.decoded.args) ? (call.decoded.args as unknown[]) : [];
            const inputs = call.decoded.inputs ?? [];

            return (
              <React.Fragment key={`${call.to}:${call.data}:${i}`}>
                <div>{"      {"}</div>
                <div>
                  {`        "to": "`}
                  {renderAddressValue(call.to, call.tokenLabel || call.contractName)}
                  {`",`}
                </div>
                <div>{`        "data": "${call.decoded.functionName}(`}</div>
                {args.map((arg, idx) => (
                  <div key={`${idx}:${safeJsonStringify(arg)}`}>
                    {"          "}
                    {renderInlineDecodedArg(arg, inputs[idx], 5)}
                    {idx < args.length - 1 ? "," : ""}
                  </div>
                ))}
                <div>{`        )"`}</div>
                <div>{`      }${i < decodedOkCalls.length - 1 ? "," : ""}`}</div>
              </React.Fragment>
            );
          })}
          <div>{"    ]"}</div>
          <div>{"  }"}</div>
          <div>{"]"}</div>
        </pre>
      );
    }

    return (
      <pre className="whitespace-pre-wrap break-words">
        <div>[</div>
        {decodedOkCalls.map((call, i) => {
          const args = Array.isArray(call.decoded.args) ? (call.decoded.args as unknown[]) : [];
          const inputs = call.decoded.inputs ?? [];

          return (
            <React.Fragment key={`${call.to}:${call.data}:${i}`}>
              <div>{"  {"}</div>
              <div>
                {`    "to": "`}
                {renderAddressValue(call.to, call.tokenLabel || call.contractName)}
                {`",`}
              </div>
              <div>{`    "data": "${call.decoded.functionName}(`}</div>
              {args.map((arg, idx) => (
                <div key={`${idx}:${safeJsonStringify(arg)}`}>
                  {"      "}
                  {renderInlineDecodedArg(arg, inputs[idx], 3)}
                  {idx < args.length - 1 ? "," : ""}
                </div>
              ))}
              <div>{`    )"`}</div>
              <div>{`  }${i < decodedOkCalls.length - 1 ? "," : ""}`}</div>
            </React.Fragment>
          );
        })}
        <div>]</div>
      </pre>
    );
  }

  function renderRequestJson() {
    const structuredParameters = renderStructuredParameters();

    if (personalSignPreview) {
      return (
        <SectionList>
          <SectionRow label="Method">personal_sign</SectionRow>
          <SectionRow label="Message">
            <pre className="whitespace-pre-wrap break-words">
              {personalSignPreview.message ?? "(missing)"}
            </pre>
          </SectionRow>
          {personalSignPreview.address && (
            <SectionRow label="Address">
              {renderAddressValue(
                personalSignPreview.address,
                getKnownAddressLabel(personalSignPreview.address),
              )}
            </SectionRow>
          )}
        </SectionList>
      );
    }

    return (
      <div className="space-y-3">
        <SectionList>
          <SectionRow label="Method">{method ?? "(missing)"}</SectionRow>
        </SectionList>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3>Parameters</h3>
          {renderPreviewModeControl()}
        </div>
        {requestPreviewMode === "decoded" && hasSuccessfulDecoding ? (
          <div className="space-y-3">
            {method === "eth_sendTransaction" && isJsonObject(rpcParams?.[0]) && (
              <SectionList>
                <SectionRow label="Value">
                  {renderTransactionValue(rpcParams[0].value ?? "0x0")}
                </SectionRow>
              </SectionList>
            )}
            {renderDecodedParameters()}
          </div>
        ) : structuredParameters ? (
          structuredParameters
        ) : (
          <>
            <pre className="whitespace-pre-wrap break-words">{requestParamsPreview}</pre>
            {calldataTargets.length > 0 &&
              decodedCalls &&
              !isDecoding &&
              !hasSuccessfulDecoding && (
                <p className="text-gray-500">
                  Decoding did not resolve a function for this calldata.
                </p>
              )}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen text-gray-950">
      <main className="flex flex-col gap-5">
        <header>
          <h1>
            <a href="/">txlink</a>
          </h1>
        </header>

        {!hasRequestQuery && (
          <section className="space-y-3">
            <div>
              Encode ethereum transactions as shareable links. See the{" "}
              <a href="/SKILL.md">txlink skill</a> for formats and examples.
            </div>
            <div className="space-y-1">
              <h2>Examples</h2>
            </div>
            <div className="flex max-w-xl flex-wrap gap-2">
              <button type="button" onClick={() => window.location.assign(sampleSignPath)}>
                Sign Hello world
              </button>
              {clearSigningSamplePaths.map((sample) => (
                <button
                  type="button"
                  key={sample.name}
                  title={sample.description}
                  onClick={() => window.location.assign(sample.path)}
                >
                  {sample.name}
                </button>
              ))}
            </div>
          </section>
        )}

        {hasRequestQuery && !isConnected && (
          <section className="space-y-3">
            <div className="space-y-1">
              <h2>Wallet</h2>
              <div className="text-gray-500">Connect to continue</div>
            </div>
            {storedRequest && storedRequest.address && (
              <div className="space-y-px">
                <div className="text-gray-500">Expected address</div>
                <div className="break-words">
                  {renderAddressValue(
                    storedRequest.address,
                    getKnownAddressLabel(storedRequest.address),
                  )}
                </div>
              </div>
            )}
            <div className="space-y-3">
              <div className="flex max-w-xs flex-col gap-2">
                {connectors.map((connector) => (
                  <button type="button" key={connector.uid} onClick={() => connect({ connector })}>
                    {connector.name}
                  </button>
                ))}
              </div>
              {error?.message && (
                <div className={alertClass(true)}>
                  <div>Connection error</div>
                  <div className="mt-1">{error.message}</div>
                </div>
              )}
            </div>
          </section>
        )}

        {executionError != null && result == null && (
          <section className={alertClass(true)}>
            <div>Wallet error</div>
            <div className="mt-1 whitespace-pre-wrap">{executionError}</div>
          </section>
        )}

        {result != null && (
          <section className="space-y-3">
            <div className="space-y-1">
              <h2>Response</h2>
              <div className="text-gray-500">Copy the value and send it back</div>
            </div>
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await copyToClipboard(responseText);
                    setCopyStatus("Copied");
                  }}
                  disabled={!responseText}
                >
                  Copy
                </button>
                {copyStatus && <span className="text-gray-500">{copyStatus}</span>}
              </div>

              <textarea
                readOnly
                rows={10}
                value={responseText}
                className="min-h-24 w-full outline-none disabled:cursor-not-allowed disabled:opacity-50"
              />
            </div>
          </section>
        )}

        {hasRequestQuery && result == null && (
          <section className="space-y-3">
            <div className="space-y-1">
              <h2>Request</h2>
              <div className="text-gray-500">Review the method and parameters before opening.</div>
            </div>
            <div className="space-y-3">
              {isStoredRequestLoading ? (
                <div className="text-gray-500">Loading stored request</div>
              ) : requestError ? (
                <>
                  <div className={alertClass(true)}>
                    <div>Invalid request</div>
                    <div className="mt-1">{requestError}</div>
                  </div>
                  {personalSignPreview && renderRequestJson()}
                </>
              ) : (
                <>
                  {needsChainSwitch && (
                    <div className={alertClass(Boolean(chainSwitchError))}>
                      <div>
                        {chainSwitchError
                          ? "Chain switch failed"
                          : isSwitchingChain
                            ? "Switching chain"
                            : "Chain switch required"}
                      </div>
                      <div className="mt-1">
                        {chainSwitchError
                          ? chainSwitchError
                          : isSwitchingChain
                            ? `Approve switching to ${chainInfo ? chainInfo.name : `chainId ${requestedChainId}`} in your wallet.`
                            : `Please switch to ${chainInfo ? chainInfo.name : `chainId ${requestedChainId}`} in your wallet.`}
                      </div>
                      {!isSwitchingChain && chainInfo && (
                        <button
                          type="button"
                          className="mt-2"
                          disabled={!walletRpc}
                          onClick={() => chainSwitchMutation.mutate()}
                        >
                          {walletRpc ? `Switch to ${chainInfo.name}` : "Connecting to your wallet…"}
                        </button>
                      )}
                    </div>
                  )}

                  {renderRequestJson()}
                  {renderSimulation()}
                </>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => executionMutation.mutate()}
                  disabled={!canOpenRequest || isExecuting}
                >
                  {isExecuting ? <>Opening</> : <>Open Request</>}
                </button>
                {storedRequest && storedRequest.status !== "pending" && (
                  <span className="text-gray-500">Already {storedRequest.status}</span>
                )}
              </div>
              {!canOpenRequest && !isExecuting && unavailableRequestMessage && (
                <p className="text-gray-500">{unavailableRequestMessage}</p>
              )}
            </div>
          </section>
        )}

        {isConnected && (
          <footer className="text-gray-500">
            Connected as {connectedAddress ?? "(unknown)"}{" "}
            <a
              href="#disconnect"
              onClick={(event) => {
                event.preventDefault();
                disconnect();
              }}
            >
              Disconnect
            </a>
          </footer>
        )}

        <p style={{ marginTop: "auto" }}>
          <a href="https://github.com/stephancill/txlink">github</a>
          {" - "}
          <a href="https://x.com/stephancill">twitter</a>
          {" - "}
          <a href="https://stupidtech.net">stupidtech.net</a>
          {" - "}
          <a href="https://txlink.stupidtech.net/SKILL.md">skill</a>
        </p>

        {!hasRequestQuery && (
          <p className="text-gray-500">
            Remote Stats:{" "}
            {statsQuery.isLoading ? (
              "loading..."
            ) : statsQuery.error ? (
              "unavailable"
            ) : (
              <>
                {statsQuery.data?.total ?? 0} initiated, {statsQuery.data?.completed ?? 0} completed
                (
                {(
                  ((statsQuery.data?.completed ?? 0) / (statsQuery.data?.total || 1)) *
                  100
                ).toFixed(0)}
                %)
              </>
            )}
          </p>
        )}
      </main>
    </div>
  );
}

export default App;
