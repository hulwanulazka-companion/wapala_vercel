// unzipper 0.12.5 melakukan require malas terhadap @aws-sdk/client-s3 di helper
// s3_v3. Wapala hanya memakai unzipper lewat exceljs untuk buffer/stream lokal,
// jadi alias Turbopack diarahkan ke shim ini agar AWS SDK tidak ikut ter-bundle.
export class GetObjectCommand {
  constructor(..._args: unknown[]) {
    throw new Error("Sumber S3 tidak tersedia di Wapala.");
  }
}

export class HeadObjectCommand {
  constructor(..._args: unknown[]) {
    throw new Error("Sumber S3 tidak tersedia di Wapala.");
  }
}
