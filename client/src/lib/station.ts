import { useQuery } from "@tanstack/react-query";

/** The station this copy is set up for. Links are null when there is nothing real to open. */
export interface StationStatus {
  mode: "off" | "simulated" | "test" | "live";
  refusal: string | null;
  adminUrl: string | null;
  publicUrl: string | null;
  stationId: string | null;
  streamConfigured: boolean;
}

export const useStation = () => useQuery<StationStatus>({ queryKey: ["/api/station/status"] }).data;
