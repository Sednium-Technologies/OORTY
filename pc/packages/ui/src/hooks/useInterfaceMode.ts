import { useOortyStoreWithDefault } from "@/store/StoreProvider.js";

export function useIsOfficeMode(): boolean {
  return useOortyStoreWithDefault((state) => state.interfaceMode === "office", false);
}
