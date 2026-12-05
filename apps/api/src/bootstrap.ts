import dotenv from 'dotenv';
import path from 'path';

// Load environment variables immediately before any other imports evaluate
dotenv.config();
dotenv.config({ path: path.join(__dirname, '../.env') });
dotenv.config({ path: path.join(__dirname, '../../../.env') }); // Root .env

// Written, not read: `env` is the validated read facade, so the process is
// configured directly and the value is visible to the proxy once it parses.
process.env.IS_API = 'true';
