
/************************************************************
 * APAIT - GRUPO O
 * CAMP FIRE (CALIFORNIA, 2018)
 *
 * ARCHIVO: 03_indices_nbr_dnbr.js
 * OBJETIVO: Calcular NBR PRE, NBR POST y dNBR
 ************************************************************/


// 1. CARGAR EL PERÍMETRO DEL INCENDIO

var mtbs = ee.FeatureCollection(
  'USFS/GTAC/MTBS/burned_area_boundaries/v1'
);

var paradise = ee.Geometry.Point([-121.6219, 39.7596]);

var campFire = mtbs
  .filter(ee.Filter.eq('Incid_Name', 'CAMP'))
  .filterBounds(paradise);

var perimetroCamp = ee.Feature(campFire.first()).geometry();

var aoi = perimetroCamp.buffer(10000);


// 2. CARGAR LA COLECCIÓN SENTINEL-2 L1C

var S2 = ee.ImageCollection('COPERNICUS/S2_HARMONIZED');


// 3. SELECCIONAR LAS IMÁGENES PRE Y POST

var coleccionPRE = S2
  .filterBounds(aoi)
  .filterDate('2018-10-07', '2018-10-08');

var coleccionPOST = S2
  .filterBounds(aoi)
  .filterDate('2018-12-31', '2019-01-01');


// 4. DEFINIR LA MÁSCARA DE NUBES QA60

function mascaraQA60(imagen) {

  var qa = imagen.select('QA60');

  var nubes = qa.bitwiseAnd(1 << 10).eq(0);

  var cirros = qa.bitwiseAnd(1 << 11).eq(0);

  var mascara = nubes.and(cirros);

  return imagen.updateMask(mascara);
}


// 5. APLICAR LA MÁSCARA A LAS DOS COLECCIONES

coleccionPRE = coleccionPRE.map(mascaraQA60);

coleccionPOST = coleccionPOST.map(mascaraQA60);



// 6. COMBINAR LAS TESELAS Y DEFINIR LA PROYECCIÓN

// Obtener la proyección nativa de la banda B12 (20 metros)
var proyeccionAnalisis = ee.Image(coleccionPRE.first())
  .select('B12')
  .projection();

// Crear los mosaicos con la proyección de análisis
var imagenPRE = coleccionPRE
  .mosaic()
  .setDefaultProjection(proyeccionAnalisis)
  .clip(aoi);

var imagenPOST = coleccionPOST
  .mosaic()
  .setDefaultProjection(proyeccionAnalisis)
  .clip(aoi);



// 7. COMPROBAR LA CARGA DE LAS IMÁGENES

print('Número de imágenes PRE:', coleccionPRE.size());

print('Número de imágenes POST:', coleccionPOST.size());

print('Bandas disponibles PRE:', imagenPRE.bandNames());

print('Bandas disponibles POST:', imagenPOST.bandNames());



/************************************************************
 * 8. CALCULAR LOS ÍNDICES NBR
 ************************************************************/

// NBR de la imagen anterior al incendio
var NBR_PRE = imagenPRE
  .normalizedDifference(['B8', 'B12'])
  .rename('NBR_PRE');

// NBR de la imagen posterior al incendio
var NBR_POST = imagenPOST
  .normalizedDifference(['B8', 'B12'])
  .rename('NBR_POST');


// 9. MOSTRAR LOS ÍNDICES EN EL MAPA

var visualizacionNBR = {
  min: -1,
  max: 1,
  palette: ['red', 'white', 'green']
};

Map.centerObject(perimetroCamp, 10);

Map.addLayer(
  NBR_PRE,
  visualizacionNBR,
  'NBR PRE - 7 octubre 2018',
  false
);

Map.addLayer(
  NBR_POST,
  visualizacionNBR,
  'NBR POST - 31 diciembre 2018',
  false
);


// 10. COMPROBAR LOS RESULTADOS

print('NBR PRE:', NBR_PRE);

print('NBR POST:', NBR_POST);

print('Bandas NBR PRE:', NBR_PRE.bandNames());

print('Bandas NBR POST:', NBR_POST.bandNames());




/************************************************************
 * 11. CALCULAR EL dNBR
 ************************************************************/

// Restar el NBR posterior al NBR anterior al incendio
var dNBR = NBR_PRE.subtract(NBR_POST)
  .rename('dNBR');


// 12. VISUALIZAR EL dNBR

var visualizaciondNBR = {
  min: -0.5,
  max: 1,
  palette: ['green', 'white', 'yellow', 'orange', 'red']
};

Map.addLayer(
  dNBR,
  visualizaciondNBR,
  'dNBR - Camp Fire',
  true
);



/************************************************************
 * 13. COMPROBAR LOS RESULTADOS DEL dNBR
 ************************************************************/

print('Imagen dNBR:', dNBR);

print('Bandas dNBR:', dNBR.bandNames());

print('Estadísticas del dNBR en el AOI:', dNBR.reduceRegion({
  reducer: ee.Reducer.mean().combine(
    ee.Reducer.minMax(),
    '',
    true
  ),
  geometry: aoi,
  scale: 20,
  maxPixels: 1e10
}));



/************************************************************
 * 14. COMPROBAR LA PROYECCIÓN Y RESOLUCIÓN DEL dNBR
 ************************************************************/

print('Proyección de NBR PRE:', NBR_PRE.projection());

print('Proyección de NBR POST:', NBR_POST.projection());

print('Proyección de dNBR:', dNBR.projection());

print('Proyección de la banda B12:', imagenPRE.select('B12').projection());



/************************************************************
 * 15. COMPROBAR LA PROYECCIÓN CORREGIDA
 ************************************************************/

print('Proyección de análisis:', proyeccionAnalisis);

print('Proyección PRE corregida:', imagenPRE.projection());

print('Proyección POST corregida:', imagenPOST.projection());

print('Proyección NBR PRE:', NBR_PRE.projection());

print('Proyección NBR POST:', NBR_POST.projection());

print('Proyección dNBR:', dNBR.projection());




/************************************************************
 * 16. HISTOGRAMA DEL dNBR
 ************************************************************/

var histogramaDNB = ui.Chart.image.histogram({
  image: dNBR,
  region: aoi, //geometría utilizada
  scale: 20,
  maxBuckets: 200,
  maxPixels: 1e9
}).setOptions({
  title: 'Histograma de dNBR - Camp Fire',
  hAxis: {title: 'Valor dNBR'},
  vAxis: {title: 'Número de píxeles'},
  legend: {position: 'none'}
});

print('Histograma del dNBR:', histogramaDNB);




/************************************************************
 * 17. CALCULAR EL UMBRAL AUTOMÁTICO DE OTSU
 ************************************************************/

// Función que calcula el umbral de Otsu a partir de un histograma
function otsu(histograma) {

  histograma = ee.Dictionary(histograma);

  var cuentas = ee.Array(histograma.get('histogram'));

  var medias = ee.Array(histograma.get('bucketMeans'));

  var n = medias.length().get([0]);

  var total = cuentas.reduce(ee.Reducer.sum(), [0]).get([0]);

  var suma = medias.multiply(cuentas)
    .reduce(ee.Reducer.sum(), [0]).get([0]);

  var media = suma.divide(total);

  var varEntre = ee.List.sequence(1, n.subtract(1)).map(function(i) {

    var cA = cuentas.slice(0, 0, i);

    var nA = cA.reduce(ee.Reducer.sum(), [0]).get([0]);

    var mA = medias.slice(0, 0, i).multiply(cA)
      .reduce(ee.Reducer.sum(), [0]).get([0]).divide(nA);

    var nB = total.subtract(nA);

    var mB = suma.subtract(nA.multiply(mA)).divide(nB);

    return nA.multiply(mA.subtract(media).pow(2))
      .add(nB.multiply(mB.subtract(media).pow(2)));

  });

  return medias.slice(0, 0, n.subtract(1)).sort(varEntre).get([-1]);
}


// Obtener el histograma numérico del dNBR
var hist = dNBR.reduceRegion({
  reducer: ee.Reducer.histogram(255, 0.01),
  geometry: aoi,
  scale: 20,
  maxPixels: 1e10,
  bestEffort: true
}).get('dNBR');


// Calcular el umbral automático
var umbralOtsu = ee.Number(otsu(hist));


// Mostrar el resultado en la consola
print('Umbral automático de Otsu:', umbralOtsu);



/************************************************************
 * 18. COMPARAR UMBRAL BIBLIOGRÁFICO Y UMBRAL DE OTSU
 ************************************************************/

// 1. Definir el umbral bibliográfico utilizado por el profesor
var UMBRAL_BIBLIO = 0.10;

// 2. Crear una máscara de las zonas con dNBR superior a 0.10
var quemadoBiblio = dNBR.gt(UMBRAL_BIBLIO)
  .rename('quemado');

// 3. Crear una máscara de las zonas con dNBR superior al umbral de Otsu
var quemadoOtsu = dNBR.gt(umbralOtsu)
  .rename('quemado');

// 4. Mostrar ambas delimitaciones en el mapa
Map.addLayer(
  quemadoBiblio.selfMask(),
  {palette: ['ff8c00']},
  'Quemado - umbral bibliográfico 0.10',
  false
);

Map.addLayer(
  quemadoOtsu.selfMask(),
  {palette: ['ff0000']},
  'Quemado - umbral Otsu',
  false
);

// 5. Crear una imagen para comparar las dos delimitaciones
// 1 = solo bibliográfico; 2 = solo Otsu; 3 = ambos
var comparacion = quemadoBiblio
  .add(quemadoOtsu.multiply(2))
  .selfMask();

// 6. Mostrar el resultado de la comparación
Map.addLayer(
  comparacion,
  {
    min: 1,
    max: 3,
    palette: ['ffd700', '00bfff', 'b22222']
  },
  'Comparación de umbrales',
  true
);

// 7. Función para calcular la superficie en hectáreas
function hectareas(mascara) {

  return mascara.selfMask()
    .multiply(ee.Image.pixelArea())
    .divide(10000)
    .reduceRegion({
      reducer: ee.Reducer.sum(),
      geometry: aoi,
      scale: 20,
      maxPixels: 1e10
    })
    .get('quemado');

}

// 8. Calcular y mostrar las superficies de ambos métodos
print(
  'Superficie quemada con umbral bibliográfico (ha):',
  hectareas(quemadoBiblio)
);

print(
  'Superficie quemada con umbral Otsu (ha):',
  hectareas(quemadoOtsu)
);

// 9. Mostrar también los dos umbrales en la consola
print('Umbral bibliográfico:', UMBRAL_BIBLIO);
print('Umbral automático de Otsu:', umbralOtsu);



/************************************************************
 * 19. CALCULAR SUPERFICIES DENTRO DEL PERÍMETRO OFICIAL
 ************************************************************/

// Función para calcular hectáreas dentro del perímetro del incendio
function hectareasPerimetro(mascara) {

  return mascara.selfMask()
    .multiply(ee.Image.pixelArea())
    .divide(10000)
    .reduceRegion({
      reducer: ee.Reducer.sum(),
      geometry: perimetroCamp,
      scale: 20,
      maxPixels: 1e10
    })
    .get('quemado');

}

// Superficie con umbral bibliográfico dentro del perímetro
var superficieBiblioPerimetro = hectareasPerimetro(quemadoBiblio);

// Superficie con umbral Otsu dentro del perímetro
var superficieOtsuPerimetro = hectareasPerimetro(quemadoOtsu);

// Mostrar resultados
print(
  'Superficie bibliográfica dentro del perímetro MTBS (ha):',
  superficieBiblioPerimetro
);

print(
  'Superficie Otsu dentro del perímetro MTBS (ha):',
  superficieOtsuPerimetro
);



/************************************************************
 * 20. CALCULAR OTSU SOLO DENTRO DEL PERÍMETRO MTBS
 ************************************************************/

// Obtener el histograma del dNBR dentro del perímetro oficial
var histPerimetro = dNBR.reduceRegion({
  reducer: ee.Reducer.histogram(255, 0.01),
  geometry: perimetroCamp,
  scale: 20,
  maxPixels: 1e10,
  bestEffort: true
}).get('dNBR');

// Aplicar la función Otsu que ya hemos definido en la sección 17
var umbralOtsuPerimetro = ee.Number(otsu(histPerimetro));

// Mostrar el resultado
print(
  'Umbral Otsu calculado solo dentro del perímetro MTBS:',
  umbralOtsuPerimetro
);


/************************************************************
 * 21. COMPROBACIONES DE DIAGNÓSTICO
 ************************************************************/

var proyeccion = dNBR.projection();

// Comprobación 1: fracción del perímetro con dNBR válido (1 = todo)
print('1. Fracción del perímetro con dNBR válido:',
  dNBR.mask().reduceRegion({
    reducer: ee.Reducer.mean(),
    geometry: perimetroCamp,
    crs: proyeccion,
    scale: 20,
    maxPixels: 1e13,
    tileScale: 4
  }));

// Comprobación 2: dNBR mediano en zona sin quemar (anillo exterior)
var anillo = aoi.difference(perimetroCamp.buffer(1000));

print('2. dNBR mediano en zona sin quemar:',
  dNBR.reduceRegion({
    reducer: ee.Reducer.median(),
    geometry: anillo,
    crs: proyeccion,
    scale: 20,
    maxPixels: 1e13,
    tileScale: 4
  }));
  
  
  /************************************************************
 * 22. DIAGNÓSTICO: ¿QUÉ HAY FUERA DEL PERÍMETRO?
 ************************************************************/

// NLCD 2016 (anterior al incendio). Comprobad nombre y banda en el catálogo.
var nlcd = ee.ImageCollection('USGS/NLCD_RELEASES/2016_REL')
  .filter(ee.Filter.eq('system:index', '2016'))
  .first()
  .select('landcover');

var regionFuera = aoi.difference(perimetroCamp);

// Hectáreas con dNBR > 0,10 FUERA del perímetro, por clase NLCD
var fueraPorNLCD = ee.Image.pixelArea().divide(10000)
  .updateMask(dNBR.gt(0.10))
  .addBands(nlcd)
  .reduceRegion({
    reducer: ee.Reducer.sum().group({groupField: 1, groupName: 'clase'}),
    geometry: regionFuera,
    crs: proyeccion,
    scale: 20,
    maxPixels: 1e13,
    tileScale: 4
  });

print('22a. Falsos positivos (>0,10) fuera del perímetro por clase NLCD:',
  fueraPorNLCD);

/************************************************************
 * 23. SEVERIDAD MTBS DENTRO DEL PERÍMETRO (REFERENCIA)
 ************************************************************/

var sevMTBS = ee.Image(
  ee.ImageCollection('USFS/GTAC/MTBS/annual_burn_severity_mosaics/v1')
    .filterDate('2018-01-01', '2019-01-01')
    .filterBounds(aoi)
    .first()
).select('Severity');

var sevMTBSPorClase = ee.Image.pixelArea().divide(10000)
  .addBands(sevMTBS)
  .reduceRegion({
    reducer: ee.Reducer.sum().group({groupField: 1, groupName: 'clase'}),
    geometry: perimetroCamp,
    crs: sevMTBS.projection(),
    scale: 30,
    maxPixels: 1e13,
    tileScale: 4
  });

print('23. MTBS: ha por clase de severidad dentro del perímetro ' +
  '(1 = sin quemar/baja, 2 = baja, 3 = moderada, 4 = alta):', sevMTBSPorClase);

/************************************************************
 * 24. OTSU EN UN ENTORNO MÁS EQUILIBRADO (perímetro + 2 km)
 ************************************************************/

var regionOtsu = perimetroCamp.buffer(2000);

var hist2km = dNBR.reduceRegion({
  reducer: ee.Reducer.histogram(255, 0.01),
  geometry: regionOtsu,
  crs: proyeccion,
  scale: 20,
  maxPixels: 1e13,
  tileScale: 4
}).get('dNBR');

var umbralOtsu2km = ee.Number(otsu(hist2km));
print('24. Otsu en perímetro + 2 km:', umbralOtsu2km);



/************************************************************
 * 25. SENSIBILIDAD AL UMBRAL (versión ligera)
 ************************************************************/

var zona2km = perimetroCamp.buffer(2000);

// Referencia: MTBS clases 2-4 (baja, moderada, alta)
var refQuemado = sevMTBS.gte(2).and(sevMTBS.lte(4)).unmask(0);

// Cultivos NLCD 2016
var cultivos = nlcd.eq(81).or(nlcd.eq(82)).unmask(0);

function tablaUmbral(u) {
  var nuestro = dNBR.gt(u).unmask(0).and(cultivos.not());

  // 0 = ninguno, 1 = solo nuestro, 2 = solo MTBS, 3 = coinciden
  var codigo = nuestro.add(refQuemado.multiply(2))
    .rename('codigo').toByte();

  var r = ee.Image.pixelArea().divide(10000)
    .addBands(codigo)
    .reduceRegion({
      reducer: ee.Reducer.sum().group({
        groupField: 1,
        groupName: 'codigo'
      }),
      geometry: zona2km,
      crs: proyeccion,
      scale: 30,
      maxPixels: 1e13,
      tileScale: 16
    });

  print('Umbral ' + u + ' (1 = solo nuestro, 2 = solo MTBS, 3 = coinciden):', r);
}

// Ejecutad de uno en uno: dejad solo una línea sin comentar.
tablaUmbral(0.10);
//tablaUmbral(0.15);
//tablaUmbral(0.20);
//tablaUmbral(0.255);
