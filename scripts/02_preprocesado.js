
/************************************************************
 * APAIT - GRUPO O
 * CAMP FIRE (CALIFORNIA, 2018)
 * ARCHIVO: 02_preprocesado.js
 *
 * PASO 2. BÚSQUEDA DE IMÁGENES SENTINEL-2 PRE Y POST
 ************************************************************/

// 1. Cargar el perímetro del Camp Fire desde MTBS
var mtbs = ee.FeatureCollection(
  'USFS/GTAC/MTBS/burned_area_boundaries/v1'
);

// 2. Crear el punto de referencia de Paradise
var paradise = ee.Geometry.Point([-121.6219, 39.7596]);

// 3. Recuperar el registro del Camp Fire
var campFire = mtbs
  .filter(ee.Filter.eq('Incid_Name', 'CAMP'))
  .filterBounds(paradise);

// 4. Obtener la geometría del incendio
var registroCamp = ee.Feature(campFire.first());
var perimetroCamp = registroCamp.geometry();

// 5. Reconstruir el AOI con un margen de 10 km
var aoi = perimetroCamp.buffer(10000);

// 6. Cargar la colección Sentinel-2 L1C armonizada
var S2 = ee.ImageCollection('COPERNICUS/S2_HARMONIZED');

// 7. Definir las fechas de las imágenes PRE
var PRE = ['2018-10-01', '2018-11-01'];

// 8. Definir las fechas de las imágenes POST
var POST = ['2018-12-01', '2019-02-01'];

// 9. Buscar imágenes PRE que cubran el AOI
var imagenesPRE = S2
  .filterBounds(aoi)
  .filterDate(PRE[0], PRE[1]);

// 10. Buscar imágenes POST que cubran el AOI
var imagenesPOST = S2
  .filterBounds(aoi)
  .filterDate(POST[0], POST[1]);

// 11. Mostrar el número de imágenes encontradas
print('Número de imágenes PRE:', imagenesPRE.size());
print('Número de imágenes POST:', imagenesPOST.size());

// 12. Mostrar las 15 escenas PRE con menor porcentaje de nubes
print(
  '15 mejores escenas PRE por nubosidad:',
  imagenesPRE.sort('CLOUDY_PIXEL_PERCENTAGE').limit(15)
);

// 13. Mostrar las 15 escenas POST con menor porcentaje de nubes
print(
  '15 mejores escenas POST por nubosidad:',
  imagenesPOST.sort('CLOUDY_PIXEL_PERCENTAGE').limit(15)
);

// 14. Mostrar las fechas de todas las imágenes PRE
print(
  'Fechas de las imágenes PRE:',
  imagenesPRE.aggregate_array('system:time_start')
);

// 15. Mostrar las fechas de todas las imágenes POST
print(
  'Fechas de las imágenes POST:',
  imagenesPOST.aggregate_array('system:time_start')
);

// 16. Centrar el mapa en el área de estudio
Map.centerObject(aoi, 10);

// 17. Mostrar el perímetro del incendio
Map.addLayer(
  perimetroCamp,
  {color: 'red'},
  'Perímetro Camp Fire'
);

// 18. Mostrar el AOI
Map.addLayer(
  aoi,
  {color: 'blue'},
  'AOI - 10 km'
);



// 19. Crear una tabla informativa de las imágenes PRE
var tablaPRE = ee.FeatureCollection(
  imagenesPRE.toList(imagenesPRE.size()).map(function(elemento) {

    // Convertir cada elemento de la lista en una imagen
    var imagen = ee.Image(elemento);

    // Crear un registro con sus datos principales
    return ee.Feature(null, {
      fecha: ee.Date(imagen.get('system:time_start'))
        .format('YYYY-MM-dd'),

      nubosidad: imagen.get('CLOUDY_PIXEL_PERCENTAGE'),

      tile: imagen.get('MGRS_TILE'),

      id: imagen.get('system:index')
    });
  })
);

// 20. Crear una tabla informativa de las imágenes POST
var tablaPOST = ee.FeatureCollection(
  imagenesPOST.toList(imagenesPOST.size()).map(function(elemento) {

    var imagen = ee.Image(elemento);

    return ee.Feature(null, {
      fecha: ee.Date(imagen.get('system:time_start'))
        .format('YYYY-MM-dd'),

      nubosidad: imagen.get('CLOUDY_PIXEL_PERCENTAGE'),

      tile: imagen.get('MGRS_TILE'),

      id: imagen.get('system:index')
    });
  })
);

// 21. Ordenar las imágenes PRE de menor a mayor nubosidad
tablaPRE = tablaPRE.sort('nubosidad');

// 22. Ordenar las imágenes POST de menor a mayor nubosidad
tablaPOST = tablaPOST.sort('nubosidad');

// 23. Mostrar las tablas en la consola
print('Tabla PRE ordenada por nubosidad:', tablaPRE);
print('Tabla POST ordenada por nubosidad:', tablaPOST);




/************************************************************
 * PASO 3. MOSTRAR LOS VALORES DE LAS 5 MEJORES ESCENAS
 ************************************************************/

// 1. Seleccionar las 5 escenas PRE con menor nubosidad
var mejoresPRE = tablaPRE.limit(5);

// 2. Seleccionar las 5 escenas POST con menor nubosidad
var mejoresPOST = tablaPOST.limit(5);

// 3. Mostrar los datos de las escenas PRE
print('PRE - Fechas:', mejoresPRE.aggregate_array('fecha'));
print('PRE - Nubosidad (%):', mejoresPRE.aggregate_array('nubosidad'));
print('PRE - Teselas:', mejoresPRE.aggregate_array('tile'));
print('PRE - Identificadores:', mejoresPRE.aggregate_array('id'));

// 4. Mostrar los datos de las escenas POST
print('POST - Fechas:', mejoresPOST.aggregate_array('fecha'));
print('POST - Nubosidad (%):', mejoresPOST.aggregate_array('nubosidad'));
print('POST - Teselas:', mejoresPOST.aggregate_array('tile'));
print('POST - Identificadores:', mejoresPOST.aggregate_array('id'));




/************************************************************
 * PASO 3. VISUALIZACIÓN DE LAS ESCENAS CANDIDATAS
 ************************************************************/

// 1. Crear el mosaico PRE del 7 de octubre de 2018
var imagenPRE_07 = S2
  .filterBounds(aoi)
  .filterDate('2018-10-07', '2018-10-08')
  .mosaic()
  .clip(aoi);

// 2. Crear el mosaico POST del 6 de diciembre de 2018
var imagenPOST_06 = S2
  .filterBounds(aoi)
  .filterDate('2018-12-06', '2018-12-07')
  .mosaic()
  .clip(aoi);

// 3. Crear el mosaico POST del 31 de diciembre de 2018
var imagenPOST_31 = S2
  .filterBounds(aoi)
  .filterDate('2018-12-31', '2019-01-01')
  .mosaic()
  .clip(aoi);

// 4. Definir la visualización en color natural
var visualizacionRGB = {
  bands: ['B4', 'B3', 'B2'],
  min: 0,
  max: 3000,
  gamma: 1.2
};

// 5. Mostrar las tres imágenes en el mapa
Map.addLayer(
  imagenPRE_07,
  visualizacionRGB,
  'PRE - 7 octubre 2018',
  true
);

Map.addLayer(
  imagenPOST_06,
  visualizacionRGB,
  'POST - 6 diciembre 2018',
  false
);

Map.addLayer(
  imagenPOST_31,
  visualizacionRGB,
  'POST - 31 diciembre 2018',
  false
);

// 6. Mostrar el perímetro del incendio como referencia
Map.addLayer(
  perimetroCamp,
  {color: 'red'},
  'Perímetro Camp Fire',
  true
);

// 7. Mostrar el AOI como referencia
Map.addLayer(
  aoi,
  {color: 'blue'},
  'AOI',
  false
);

// 8. Comprobar cuántas teselas hay en cada fecha
print(
  'Teselas PRE 7 octubre:',
  S2.filterBounds(aoi)
    .filterDate('2018-10-07', '2018-10-08')
    .size()
);

print(
  'Teselas POST 6 diciembre:',
  S2.filterBounds(aoi)
    .filterDate('2018-12-06', '2018-12-07')
    .size()
);

print(
  'Teselas POST 31 diciembre:',
  S2.filterBounds(aoi)
    .filterDate('2018-12-31', '2019-01-01')
    .size()
);



/************************************************************
 * PASO 4. MÁSCARA INICIAL DE NUBES CON QA60
 ************************************************************/

// 1. Crear una función para enmascarar nubes y cirros
function mascaraQA60(imagen) {

  // Seleccionar la banda QA60
  var qa = imagen.select('QA60');

  // Detectar píxeles sin nubes opacas (bit 10)
  var nubes = qa.bitwiseAnd(1 << 10).eq(0);

  // Detectar píxeles sin cirros (bit 11)
  var cirros = qa.bitwiseAnd(1 << 11).eq(0);

  // Conservar únicamente píxeles sin nubes ni cirros
  var mascara = nubes.and(cirros);

  // Aplicar la máscara a todas las bandas de la imagen
  return imagen.updateMask(mascara);
}


// 2. Seleccionar las imágenes PRE del 7 de octubre
var coleccionPRE_QA60 = S2
  .filterBounds(aoi)
  .filterDate('2018-10-07', '2018-10-08')
  .map(mascaraQA60);


// 3. Seleccionar las imágenes POST del 31 de diciembre
var coleccionPOST_QA60 = S2
  .filterBounds(aoi)
  .filterDate('2018-12-31', '2019-01-01')
  .map(mascaraQA60);


// 4. Crear los mosaicos con las imágenes enmascaradas
var imagenPRE_limpia = coleccionPRE_QA60
  .mosaic()
  .clip(aoi);

var imagenPOST_limpia = coleccionPOST_QA60
  .mosaic()
  .clip(aoi);


// 5. Mostrar las imágenes enmascaradas
Map.addLayer(
  imagenPRE_limpia,
  visualizacionRGB,
  'PRE - 7 octubre - máscara QA60',
  false
);

Map.addLayer(
  imagenPOST_limpia,
  visualizacionRGB,
  'POST - 31 diciembre - máscara QA60',
  false
);


// 6. Comprobar el número de imágenes utilizadas
print(
  'Número de imágenes PRE con QA60:',
  coleccionPRE_QA60.size()
);

print(
  'Número de imágenes POST con QA60:',
  coleccionPOST_QA60.size()
);


/************************************************************
 * PASO 5. MOSTRAR EL PERÍMETRO POR ENCIMA DE LAS IMÁGENES
 ************************************************************/

Map.addLayer(
  perimetroCamp,
  {color: 'red'},
  'Perímetro Camp Fire - referencia final',
  true
);





/************************************************************
 * PASO 6. COMPROBACIÓN DE BANDAS DE LAS IMÁGENES PRE Y POST
 ************************************************************/

// 1. Obtener los nombres de las bandas de la imagen PRE
var bandasPRE = imagenPRE_limpia.bandNames();

// 2. Obtener los nombres de las bandas de la imagen POST
var bandasPOST = imagenPOST_limpia.bandNames();

// 3. Mostrar todas las bandas disponibles
print('Bandas disponibles en PRE:', bandasPRE);
print('Bandas disponibles en POST:', bandasPOST);

// 4. Comprobar si existe la banda B8 (NIR)
print('PRE contiene B8:', bandasPRE.contains('B8'));
print('POST contiene B8:', bandasPOST.contains('B8'));

// 5. Comprobar si existe la banda B12 (SWIR2)
print('PRE contiene B12:', bandasPRE.contains('B12'));
print('POST contiene B12:', bandasPOST.contains('B12'));

