import { describe, expect, test } from 'vitest'
import {
  booleanise,
  dalAddressToKitsAddress,
  kitsAddressToDalAddress,
  transformDateTimeToISO,
  transformEntityStatus,
  transformPageInfo,
  transformToISODate
} from '../../../app/transformers/common.js'

describe('Common transformers', () => {
  describe('Address transformer', () => {
    const kitsAddress = {
      address1: 'line1',
      address2: 'line2',
      address3: 'line3',
      address4: 'line4',
      address5: 'line5',
      pafOrganisationName: 'paf organisation name',
      buildingNumberRange: 'building number range',
      buildingName: 'building name',
      flatName: 'flat name',
      street: 'street',
      city: 'city',
      county: 'county',
      postalCode: 'postal code',
      country: 'country',
      uprn: 'uprn',
      dependentLocality: 'dependent locality',
      doubleDependentLocality: 'double dependent locality',
      addressTypeId: 'address type'
    }

    const dalAddress = {
      line1: 'line1',
      line2: 'line2',
      line3: 'line3',
      line4: 'line4',
      line5: 'line5',
      pafOrganisationName: 'paf organisation name',
      buildingNumberRange: 'building number range',
      buildingName: 'building name',
      flatName: 'flat name',
      street: 'street',
      city: 'city',
      county: 'county',
      postalCode: 'postal code',
      country: 'country',
      uprn: 'uprn',
      dependentLocality: 'dependent locality',
      doubleDependentLocality: 'double dependent locality',
      typeId: 'address type'
    }

    test('should fill dal address with supplied fields', () => {
      expect(kitsAddressToDalAddress(kitsAddress)).toEqual(dalAddress)
    })

    test('should fill kits address with supplied fields', () => {
      expect(dalAddressToKitsAddress(dalAddress)).toEqual(kitsAddress)
    })
  })

  describe('Entity status transformer', () => {
    const entity = {
      locked: true,
      deactivated: false,
      confirmed: true
    }

    test('should transform entity status correctly', () => {
      expect(transformEntityStatus(entity)).toEqual({
        locked: true,
        deactivated: false,
        confirmed: true
      })
    })
  })

  describe('booleanise function', () => {
    test('should return true for truthy values', () => {
      expect(booleanise(true)).toBe(true)
      expect(booleanise(1)).toBe(true)
      expect(booleanise('true')).toBe(true)
    })

    test('should return false for falsy values', () => {
      expect(booleanise(false)).toBe(false)
      expect(booleanise(0)).toBe(false)
      expect(booleanise(null)).toBe(false)
      expect(booleanise(undefined)).toBe(false)
      expect(booleanise('no')).toBe(false)
      expect(booleanise('yes')).toBe(false)
    })
  })

  describe('transformToISODate', () => {
    test('should return iso string for valid values', () => {
      expect(transformToISODate('1752246672000')).toBe('2025-07-11T15:11:12.000Z')
      expect(transformToISODate('2025-07-11T15:11:12.000Z')).toBe('2025-07-11T15:11:12.000Z')
      expect(transformToISODate(1752246672000)).toBe('2025-07-11T15:11:12.000Z')
    })

    test('should return null for invalid values', () => {
      expect(transformToISODate('')).toBe(null)
      expect(transformToISODate('2025-13-45T00:00:00.000Z')).toBe(null)
      expect(transformToISODate('abc')).toBe(null)
      expect(transformToISODate([])).toBe(null)
      expect(transformToISODate({})).toBe(null)
      expect(transformToISODate(false)).toBe(null)
      expect(transformToISODate(NaN)).toBe(null)
      expect(transformToISODate(null)).toBe(null)
      expect(transformToISODate(true)).toBe(null)
      expect(transformToISODate(undefined)).toBe(null)
    })
  })

  describe('transformDateTimeToISO', () => {
    test('should return ISO  string for valid date-time', () => {
      const iso = new Date('2015-09-16T10:50:01.000+0100').toISOString()
      expect(transformDateTimeToISO('2015-09-16T09:50:01:000+0000')).toEqual(iso)
      expect(transformDateTimeToISO('2015-09-16T09:50:01:000Z')).toEqual(iso)
    })

    test('should default to UTC if no timezone is provided', () => {
      const iso = new Date('2015-09-16T10:50:01.000Z').toISOString()
      expect(transformDateTimeToISO('2015-09-16T10:50:01')).toEqual(iso)
    })

    test('should return null for invalid date', () => {
      expect(transformDateTimeToISO(new Date('invalid'))).toBe(null)
    })
  })
  describe('transformPageInfo', () => {
    test('should map upstream page fields', () => {
      expect(
        transformPageInfo({
          number: 2,
          size: 20,
          totalPages: 3,
          numberOfElements: 20,
          totalElements: 41
        })
      ).toEqual({ number: 2, size: 20, totalPages: 3, totalElements: 41 })
    })

    test('should handle missing page', () => {
      expect(transformPageInfo(undefined)).toEqual({
        number: undefined,
        size: undefined,
        totalPages: undefined,
        totalElements: undefined
      })
    })
  })
})
