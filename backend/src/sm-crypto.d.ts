declare module 'sm-crypto' {
  export const sm2: {
    generateKeyPairHex(): { publicKey: string; privateKey: string };
    doEncrypt(msg: string, publicKey: string, cipherMode?: number): string;
    doDecrypt(
      cipherText: string,
      privateKey: string,
      cipherMode?: number,
      output?: 'string' | 'array'
    ): string;
  };
  export const sm3: (input: string) => string;
  export const sm4: {
    encrypt(
      input: string,
      key: string,
      options?: { mode?: string; iv?: string; output?: string }
    ): string;
    decrypt(
      input: string,
      key: string,
      options?: { mode?: string; iv?: string; output?: string }
    ): string;
  };
}
