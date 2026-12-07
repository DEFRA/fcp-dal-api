# Parcel Geometry Data

SFD require geometry data for both parcels and parcel land cover. For larger organisations this can be problematic for the DAL when requesting geometries for all parcels, as the payload can be up to 50MB in size, which adds significant load on the servers in terms of memory usage and CPU. Showing all parcels on the map at the same time can also cause slow rendering on maps, leading to a poor user experience.

This document is to come up with some solutions that we can suggest to SFD prior to agreeing on an approach to serving this data.

## Glossary

### National Grid Reference

A [National Grid Reference](https://www.ordnancesurvey.co.uk/documents/resources/guide-to-nationalgrid.pdf) is two letters followed by an even number of digits, split equally into easting then northing. A two letter reference e.g. `SE` is a 100km square. With an additional 2 digits e.g. `SE63` (easting `6`, northing `3`) it is a 10km square, with 4 digits e.g. `SE6312` a 1km square (also called a sheet id), and with 6 digits e.g. `SE631212` a 100 metre square.

### Sheet Id

A 4 digit National Grid Reference e.g. `SX4398`, identifying a 1km square. The first two digits are the easting (`43`) and the last two the northing (`98`).

### Parcel Id

A 4 digit reference e.g. `5678`, giving a point inside the parcel to the nearest 10m within its sheet.

Together with the sheet id e.g. `SX43985678` it uniquely identifies the parcel. Note that the parcel's sheet id is determined by this single point, so a parcel can extend into neighbouring sheets.

### Group

A sheet id prefix used by the upstream `group` and `groupSize` parameters: two letters followed by 0 to 4 digits. Because it is a prefix of the sheet id rather than a grid reference, the digits are **not** split equally between easting and northing, so only some lengths give a square:

| Group    | Area                        |
| -------- | --------------------------- |
| `SE`     | 100km square                |
| `SE6`    | 10km wide by 100km tall     |
| `SE63`   | 1km wide by 100km tall      |
| `SE631`  | 1km wide by 10km tall       |
| `SE6312` | 1km square (a single sheet) |

e.g. `group=SE63` is a 1km wide strip, **not** the 10km square that the grid reference `SE63` describes.

## Upstream data format

Several of the APIs return parcel data as [GeoJSON](https://geojson.org/), with coordinates in EPSG:27700. Note that [RFC 7946](https://datatracker.ietf.org/doc/html/rfc7946#section-4) requires GeoJSON coordinates to be WGS84, so this data is not strictly compliant and some off-the-shelf GeoJSON tooling may assume the wrong projection.

GeoJSON isn't a particularly good fit for GraphQL, as there are limited benefits in being able to choose which fields are returned when the majority of the response is required to display the parcels on a map. GraphQL also isn't particularly efficient with large responses, so a dedicated map server or a non-GraphQL endpoint may be more appropriate.

## Map Projection

Parcel coordinates are in EPSG:27700 (British National Grid). Mapping libraries such as OpenLayers and ArcGIS support displaying the map in this projection.

Other common mapping libraries such as Google Maps, Bing Maps, MapLibre and Mapbox GL only support Web Mercator (EPSG:3857).

EPSG:27700 can be converted to Web Mercator, either on the client (e.g. with proj4) or in the DAL, but this adds processing for every coordinate, and any tiling scheme would need to decide which projection its tiles are aligned to.

## Upstream Endpoints

### A. Return all parcel geometries once

`/lms/organisation/{organisationId}/geometries`

can be called to return all parcel geometries in a single request. This would be an efficient approach for smaller organisations, but could add significant load on the GraphQL server for larger organisations, where the uncompressed payload can be up to 50MB. In terms of server memory, with optimisations, this could add up to 300MB of memory usage per request. With our current server specification (1GB memory limit), 2 concurrent requests would crash the server.

Increasing the server memory can mitigate some of the risks, and increasing the CPU would help reduce the longer response times caused by compressing, decompressing, parsing and cloning the data.

This is the approach taken on the `Land Summary` pages in Rural Payments `https://{env}.ruraldev.org.uk/viewland/land/{organisationId}` and, surprisingly, the `Parcel Details` page `https://{env}.ruraldev.org.uk/viewland/land/{organisationId}/parcel/{sheetId}/{parcelId}`.

The endpoint requires a `bbox` parameter; passing `bbox=0,0,0,0` disables the spatial filter. It can also be filtered to show historical geometries with the `historicDate` parameter (DDMMYY).

### B. Restrict parcel geometry data to a single group

`/lms/organisation/{organisationId}/geometries?bbox=0,0,0,0&group={group}`

The `group` is a sheet id prefix (see [Group](#group)), so the more digits in the group, the smaller the area queried. A two letter group e.g. `SN` (100km square) or a full sheet id e.g. `SN1793` (1km square) will return a grid square, whilst all other lengths will return strips.

Using this approach, we only return the parcels whose sheet id starts with the group. However, a parcel's sheet id is determined by a single point inside it, so a parcel from a neighbouring sheet that extends into the requested area is left out entirely. Displaying those parcels would require requesting neighbouring groups too, and how many depends on the size of the group and the size of the parcels.

A single group of geometries is returned on the `Parcel Summary` pages in Rural Payments `https://{env}.ruraldev.org.uk/viewland/land/{organisationId}/group/{groupId}`.

Upstream caches these responses by organisation id, group and historic date. As with option A, historical geometries can be requested with `historicDate`.

### C. Restrict parcel geometry data to a bounding box

`/lms/organisation/{organisationId}/geometries?bbox={bbox}`

- the bbox is in EPSG:27700 (e.g. `minX,minY,maxX,maxY`)
- it returns parcels where the centroid is within the bounds

According to the API documentation, when filtering by bbox the responses aren't cached by Rural Payments. This could have performance implications.

Using the bbox approach, we could return just the data required for the user's current map viewport, or return parcel tiles of any size.

### D. Display centroid groups at lower zoom levels

`/lms/organisation/{organisationId}/centroids/groups`

This API returns centroids grouped by sheet id prefix, along with the count of parcels with that prefix. The coordinate doesn't appear to be the centre of the group's area (possibly the average parcel centre? TBC). The size of the groups can be changed with the `groupSize` query string parameter, which follows the same rules as [Group](#group): a group size of 2 e.g. `SE` is a 100km square, and a group size of 6 returns the number of parcels in each sheet.

This could be used to show clusters of parcels when zoomed out, but could also be used to check whether an area contains parcels before making a request for geometries.

### E. Parcel count

`/lms/organisation/{organisationId}/parcels/count`

Returns the total number of parcels in an organisation. Potentially useful on an organisation-wide summary screen, or as a way of deciding whether or not we should support returning all parcel geometries in a single request.

### F. Centroids

`/lms/organisation/{organisationId}/centroids`

Returns an array of parcel x,y coordinates (not GeoJSON). Note the number of centroids doesn't appear to exactly match that of `/lms/organisation/{organisationId}/parcels/count`. Potentially useful if we want to display a dot on the map for every parcel, or to support client-side clustering of parcels.

## Comparison

| Option             | Payload size          | Cached upstream | Parcels overlapping from neighbouring areas | Client complexity                       |
| ------------------ | --------------------- | --------------- | ------------------------------------------- | --------------------------------------- |
| A. All geometries  | Up to 50MB            | Yes             | n/a, all returned                           | Low                                     |
| B. Group           | Depends on group size | Yes             | Missing                                     | Medium: choose groups, fetch neighbours |
| C. Bounding box    | Depends on bbox size  | No              | Missing                                     | Medium: fetch on viewport change        |
| D. Centroid groups | Small                 | TBC             | n/a                                         | Combined with B or C                    |

## Prototype

The `spike/land-geometry` branch adds two experimental (`@wip`) fields to `BusinessLand`, both returning GeoJSON in EPSG:27700:

- `parcelGeometries(group: String!, date: Date)`: option B. Returns a `FeatureCollection` for a single group.
- `parcelGeometry(sheetId: ID!, parcelId: ID!, date: Date)`: fetches with `group={sheetId}` and filters to the requested parcel in the DAL. Because a parcel's sheet id always matches the group, this avoids the edge problem in option B and keeps the upstream response small.

## Recommendation

TBC
