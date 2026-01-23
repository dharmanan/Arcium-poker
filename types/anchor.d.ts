declare module "@coral-xyz/anchor" {
	export type AnchorProvider = any;
	export const AnchorProvider: any;
	export type Idl = any;
	export class Program<IDL = Idl> {
		constructor(idl: IDL, programId: any, provider: any);
		methods: any;
	}
	export class Wallet {
		constructor(payer: any);
		publicKey: any;
	}
	export function setProvider(provider: any): void;
	export const workspace: any;
}
