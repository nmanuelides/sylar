import type { Device, DeviceBrand } from '@/types/watchface';

export const DEVICES: Device[] = [
  { brand: 'amazfit', id: 'balance', name: 'Amazfit Balance', screen: '1.5" AMOLED', width: 480, height: 480, shape: 'round' },
  { brand: 'amazfit', id: 'balance2', name: 'Amazfit Balance 2', screen: '1.5" AMOLED', width: 480, height: 480, shape: 'round' },
  { brand: 'amazfit', id: 'balance3', name: 'Amazfit Balance 3', screen: '1.5" AMOLED', width: 480, height: 480, shape: 'round' },
  { brand: 'amazfit', id: 'gtr4', name: 'Amazfit GTR 4', screen: '1.43" AMOLED', width: 466, height: 466, shape: 'round' },
  { brand: 'amazfit', id: 'active2', name: 'Amazfit Active 2', screen: '1.32" AMOLED', width: 466, height: 466, shape: 'round', zeppName: 'Amazfit Active 2 (Round)' },
  { brand: 'amazfit', id: 'active3', name: 'Amazfit Active 3 Premium', screen: '1.32" AMOLED', width: 466, height: 466, shape: 'round' },
  { brand: 'amazfit', id: 'activemax', name: 'Amazfit Active Max', screen: '1.5" AMOLED', width: 480, height: 480, shape: 'round' },
  { brand: 'amazfit', id: 'trex3', name: 'Amazfit T-Rex 3', screen: '1.5" AMOLED', width: 480, height: 480, shape: 'round' },
  { brand: 'amazfit', id: 'cheetah-pro', name: 'Amazfit Cheetah Pro', screen: '1.45" AMOLED', width: 480, height: 480, shape: 'round' },
  { brand: 'amazfit', id: 'gts4', name: 'Amazfit GTS 4', screen: '1.75" AMOLED', width: 390, height: 450, shape: 'rect', cornerRadius: 96 },
  { brand: 'amazfit', id: 'bip5', name: 'Amazfit Bip 5', screen: '1.91" TFT', width: 320, height: 380, shape: 'rect', cornerRadius: 64 },
  // Garmin (Connect IQ) — resolutions from developer.garmin.com/connect-iq/compatible-devices
  { brand: 'garmin', id: 'venu4-45', ciqProduct: 'venu445mm', name: 'Garmin Venu 4 (45mm)', screen: '1.4" AMOLED', width: 454, height: 454, shape: 'round' },
  { brand: 'garmin', id: 'venu4-41', ciqProduct: 'venu441mm', name: 'Garmin Venu 4 (41mm)', screen: '1.2" AMOLED', width: 390, height: 390, shape: 'round' },
  { brand: 'garmin', id: 'venu3', ciqProduct: 'venu3', name: 'Garmin Venu 3', screen: '1.4" AMOLED', width: 454, height: 454, shape: 'round' },
  { brand: 'garmin', id: 'venu3s', ciqProduct: 'venu3s', name: 'Garmin Venu 3S', screen: '1.2" AMOLED', width: 390, height: 390, shape: 'round' },
  { brand: 'garmin', id: 'vivoactive6', ciqProduct: 'vivoactive6', name: 'Garmin vívoactive 6', screen: '1.2" AMOLED', width: 390, height: 390, shape: 'round' },
  { brand: 'garmin', id: 'fr265', ciqProduct: 'fr265', name: 'Garmin Forerunner 265', screen: '1.3" AMOLED', width: 416, height: 416, shape: 'round' },
  { brand: 'garmin', id: 'fr965', ciqProduct: 'fr965', name: 'Garmin Forerunner 965', screen: '1.4" AMOLED', width: 454, height: 454, shape: 'round' },
  { brand: 'garmin', id: 'fr970', ciqProduct: 'fr970', name: 'Garmin Forerunner 970', screen: '1.4" AMOLED', width: 454, height: 454, shape: 'round' },
  { brand: 'garmin', id: 'fenix8-47', ciqProduct: 'fenix847mm', name: 'Garmin fēnix 8 (47mm AMOLED)', screen: '1.4" AMOLED', width: 454, height: 454, shape: 'round' },
  { brand: 'garmin', id: 'epix2pro-51', ciqProduct: 'epix2pro51mm', name: 'Garmin epix Pro (Gen 2) 51mm', screen: '1.4" AMOLED', width: 454, height: 454, shape: 'round' },
];

export const BRANDS: { id: DeviceBrand; name: string }[] = [
  { id: 'amazfit', name: 'Amazfit' },
  { id: 'garmin', name: 'Garmin' },
];

export function devicesForBrand(brand: DeviceBrand): Device[] {
  return DEVICES.filter((d) => d.brand === brand);
}

export const DEFAULT_DEVICE_ID = 'balance';

export function getDevice(id: string): Device {
  return DEVICES.find((d) => d.id === id) ?? DEVICES[0];
}
