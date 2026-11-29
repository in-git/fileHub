declare module 'sm-crypto' {
  interface Sm2 {
    generateKeyPairHex(): { publicKey: string; privateKey: string };
    doEncrypt(msg: string, publicKey: string, cipherMode?: number): string;
    doDecrypt(
      cipherText: string,
      privateKey: string,
      cipherMode?: number,
      output?: 'string' | 'array'
    ): string;
  }

  interface SmCrypto {
    sm2: Sm2;
    sm3: (input: string) => string;
    sm4: {
      encrypt(input: string, key: string, options?: Record<string, unknown>): string;
      decrypt(input: string, key: string, options?: Record<string, unknown>): string;
    };
  }

  export const sm2: Sm2;
  export const sm3: (input: string) => string;
  const smCrypto: SmCrypto;
  export default smCrypto;
}
