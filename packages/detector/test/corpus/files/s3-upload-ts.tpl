import { S3 } from '@aws-sdk/client-s3';

const s3 = new S3({ region: 'eu-central-1', credentials: creds(['<<secret:aws-access-key-id:high>>', process.env.S3_KEY]) });

export const upload = (key: string, body: Buffer) => s3.putObject({ Bucket: 'shop-uploads', Key: key, Body: body });
