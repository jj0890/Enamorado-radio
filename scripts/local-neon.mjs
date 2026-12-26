// Test use only: lets the Neon driver reach an ordinary Postgres through the bridge on this machine.
import { neonConfig } from "@neondatabase/serverless";

neonConfig.wsProxy = () => `127.0.0.1:${process.env.SMOKE_BRIDGE_PORT}/v1`;
neonConfig.useSecureWebSocket = false;
neonConfig.pipelineTLS = false;
neonConfig.pipelineConnect = false;
