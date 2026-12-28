import { useEffect, useState } from "react";

/** [ตำบล/แขวง, รหัสไปรษณีย์] */
export type ThaiSubdistrict = [name: string, zipcode: string];
export type ThaiDistrict = [name: string, subdistricts: ThaiSubdistrict[]];
export type ThaiProvince = [name: string, districts: ThaiDistrict[]];

let loaded: Promise<ThaiProvince[]> | null = null;

function loadThaiAddress() {
  loaded ??= fetch("/data/thai-address.json")
    .then((response) => {
      if (!response.ok) throw new Error(`thai-address ${response.status}`);
      return response.json() as Promise<ThaiProvince[]>;
    })
    .catch((error) => {
      loaded = null; // Let the next form try again.
      throw error;
    });
  return loaded;
}

/** `failed` lets the form fall back to typing the address by hand. */
export function useThaiAddress(enabled: boolean) {
  const [provinces, setProvinces] = useState<ThaiProvince[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    loadThaiAddress().then(
      (data) => active && setProvinces(data),
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, [enabled]);
  return { provinces, failed };
}

export function thaiAddressOptions(
  provinces: ThaiProvince[],
  province: string,
  district: string,
) {
  const districts = provinces.find(([name]) => name === province)?.[1] ?? [];
  const subdistricts = districts.find(([name]) => name === district)?.[1] ?? [];
  return {
    provinces: provinces.map(([name]) => name),
    districts: districts.map(([name]) => name),
    subdistricts: subdistricts.map(([name]) => name),
    zipcodeOf: (subdistrict: string) =>
      subdistricts.find(([name]) => name === subdistrict)?.[1] ?? "",
  };
}
