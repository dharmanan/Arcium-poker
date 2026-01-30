/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SOLANA_RPC_URL?: string;
  readonly VITE_PROGRAM_ID?: string;
  readonly VITE_SOLANA_CLUSTER?: string;
  readonly VITE_ARCIUM_CLUSTER_OFFSET?: string;
  readonly VITE_MPC_MODE?: string;
  readonly VITE_AUTO_WALLET_OPS?: string;
  readonly VITE_CHIP_MINT?: string;
  readonly VITE_BOT_WORKER_URL?: string;
  readonly VITE_AUTO_RESUME_LAST_GAME?: string;
  readonly VITE_HOUSE_PUBLIC_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
