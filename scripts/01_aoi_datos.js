
/************************************************************
 * APAIT - GRUPO O
 * CAMP FIRE (CALIFORNIA, 2018)
 * ARCHIVO: 01_paoi_datos.js
 *
 * PASO 1.
 ************************************************************/


// 1. Cargar la colección MTBS
var mtbs = ee.FeatureCollection(
  'USFS/GTAC/MTBS/burned_area_boundaries/v1'
);

// 2. Crear el punto de referencia de Paradise
var paradise = ee.Geometry.Point([-121.6219, 39.7596]);

// 3. Crear una zona de búsqueda de 50 km
var zonaBusqueda = paradise.buffer(50000);

// 4. Buscar los perímetros cercanos cuyo nombre sea CAMP
var candidatosCamp = mtbs
  .filterBounds(zonaBusqueda)
  .filter(ee.Filter.eq('Incid_Name', 'CAMP'));

// 5. Mostrar el número de registros encontrados
print('Número de registros CAMP:', candidatosCamp.size());

// 6. Mostrar todas las propiedades del primer registro
print(
  'Nombres de los campos:',
  candidatosCamp.first().propertyNames()
);

// 7. Mostrar toda la información del primer registro
print(
  'Información del registro CAMP:',
  candidatosCamp.first()
);

// 8. Centrar el mapa en los candidatos
Map.centerObject(candidatosCamp, 10);

// 9. Representar los perímetros encontrados
Map.addLayer(
  candidatosCamp,
  {
    color: 'yellow',
    fillColor: 'ffff0055',
    width: 3
  },
  'Candidatos CAMP'
);


// 10. Obtener el primer registro CAMP
var registroCamp = ee.Feature(candidatosCamp.first());

// 11. Mostrar todos los atributos y sus valores
print('Atributos y valores:', registroCamp.toDictionary());

// 12. Mostrar la fecha de ignición
print('Fecha de ignición:', registroCamp.get('Ig_Date'));

// 13. Mostrar la superficie en acres
print('Superficie en acres:', registroCamp.get('BurnBndAc'));

// 14. Mostrar el identificador del evento
print('Identificador del evento:', registroCamp.get('Event_ID'));



// 15. Convertir la fecha almacenada a formato legible
var fechaLegible = ee.Date(registroCamp.get('Ig_Date'))
  .format('YYYY-MM-dd');

print('Fecha del incendio:', fechaLegible);

// 16. Convertir la superficie de acres a hectáreas
var superficieHa = ee.Number(registroCamp.get('BurnBndAc'))
  .multiply(0.40468564224);

print('Superficie MTBS en hectáreas:', superficieHa);

// 17. Calcular el área directamente desde la geometría
var areaGeometriaHa = registroCamp.geometry().area()
  .divide(10000);

print('Área calculada desde la geometría (ha):', areaGeometriaHa);



// 18. Obtener la geometría del perímetro del incendio
var perimetroCamp = registroCamp.geometry();

// 19. Crear el AOI con un margen de 10 km
var aoi = perimetroCamp.buffer(10000);

// 20. Centrar el mapa en el AOI
Map.centerObject(aoi, 10);

// 21. Mostrar el perímetro del incendio en rojo
Map.addLayer(
  perimetroCamp,
  {color: 'red'},
  'Perímetro Camp Fire - MTBS'
);

// 22. Mostrar el AOI en azul
Map.addLayer(
  aoi,
  {color: 'blue'},
  'AOI - margen de 10 km'
);

// 23. Comprobar la superficie del AOI en hectáreas
var superficieAOI = aoi.area().divide(10000);

print('Superficie total del AOI (ha):', superficieAOI);
