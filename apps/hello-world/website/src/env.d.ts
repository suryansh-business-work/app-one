interface ImportMetaEnv {
  /** Origin of the Hello World server, for example https://api.hello.dashapp.cloud. Client-safe. */
  readonly PUBLIC_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module '*.graphql?raw' {
  const source: string;
  export default source;
}
