// A vehicle has an installed tracker (a device kept in the bus: a dedicated
// phone or a built-in tracker) when it needs no sign-in, or when the Buspilot
// team has already set its tracker ID (vehicle.traccar_device_id). Only then
// does Office show the tracker ID.

export interface TrackerFields {
  sign_in_required: boolean
  traccar_device_id: string | null
}

export function hasTracker(v: TrackerFields): boolean {
  return !v.sign_in_required || !!v.traccar_device_id
}
