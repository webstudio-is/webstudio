let buildStorageSyncAvailable = false;

export const setBuildStorageSyncAvailable = (available: boolean) => {
  buildStorageSyncAvailable = available;
};

export const isBuildStorageSyncAvailable = () => buildStorageSyncAvailable;
