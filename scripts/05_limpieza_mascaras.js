/*******************************************************************************
 * APAIT - GRUPO O
 * CAMP FIRE, CALIFORNIA (NOVIEMBRE 2018)
 * ARCHIVO: 05_limpieza_mascaras.js
 *
 * LIMPIEZA MORFOLOGICA Y MASCARAS AUXILIARES
 *
 * Sentinel-2 L1C:
 * PRE:  7 octubre 2018
 * POST: 31 diciembre 2018
 *
 * Umbral: dNBR >= 0,10 (USGS; Otsu descartado en el script 03)
 * Cobertura: NLCD 2016 (anterior al incendio)
 * Proyeccion: UTM 10N (EPSG:32610)
 * Resolucion: 20 metros
 *******************************************************************************/


// ===== 0. ZONA DE ESTUDIO Y PARAMETROS ================================

// Cargar el perimetro oficial MTBS.
var mtbs = ee.FeatureCollection(
  'USFS/GTAC/MTBS/burned_area_boundaries/v1'
);

// Localizar el registro CAMP cerca de Paradise.
var paradise = ee.Geometry.Point([-121.6219, 39.7596]);

var campFire = mtbs
  .filter(ee.Filter.eq('Incid_Name', 'CAMP'))
  .filterBounds(paradise.buffer(50000));

var registroCamp = ee.Feature(campFire.first());

// Obtener el perimetro y crear el AOI con margen de 10 km.
var perimetroCamp = registroCamp.geometry();
var aoi = perimetroCamp.buffer(10000);

// Parametros del analisis.
var FECHA_PRE = '2018-10-07';
var FECHA_POST = '2018-12-31';

var ESCALA = 20;
var MIN_PIXELES = 25;

var UMBRAL = 0.10;   // USGS; ver script 03 (Otsu descartado)

// Coleccion Sentinel-2 L1C armonizada.
var S2 = ee.ImageCollection('COPERNICUS/S2_HARMONIZED');


// ===== 1. CARGA Y PREPROCESADO DE SENTINEL-2 ==========================

// Seleccionar las teselas de la fecha PRE.
var coleccionPRE = S2
  .filterBounds(aoi)
  .filterDate(FECHA_PRE, '2018-10-08');

// Seleccionar las teselas de la fecha POST.
var coleccionPOST = S2
  .filterBounds(aoi)
  .filterDate(FECHA_POST, '2019-01-01');

// Mostrar el numero de imagenes seleccionadas.
print('Numero de teselas PRE:', coleccionPRE.size());
print('Numero de teselas POST:', coleccionPOST.size());

// Funcion para enmascarar nubes y cirros mediante QA60.
function mascaraQA60(imagen) {
  var qa = imagen.select('QA60');

  var nubes = qa.bitwiseAnd(1 << 10).eq(0);
  var cirros = qa.bitwiseAnd(1 << 11).eq(0);

  return imagen.updateMask(nubes.and(cirros));
}

// Aplicar la mascara.
coleccionPRE = coleccionPRE.map(mascaraQA60);
coleccionPOST = coleccionPOST.map(mascaraQA60);

// Obtener la proyeccion nativa de B12 de la imagen PRE.
var proyeccionAnalisis = ee.Image(coleccionPRE.first())
  .select('B12')
  .projection();

// Crear mosaicos y recortarlos al AOI.
var imagenPRE = coleccionPRE
  .mosaic()
  .setDefaultProjection(proyeccionAnalisis)
  .clip(aoi);

var imagenPOST = coleccionPOST
  .mosaic()
  .setDefaultProjection(proyeccionAnalisis)
  .clip(aoi);

// Mostrar el compuesto POST en falso color SWIR.
Map.addLayer(
  imagenPOST,
  {
    bands: ['B12', 'B8', 'B4'],
    min: 0,
    max: 3000
  },
  '1. POST - falso color SWIR',
  false
);


// ===== 2. CALCULO DEL dNBR Y MASCARA BRUTA ============================

// Calcular NBR antes del incendio.
var NBR_PRE = imagenPRE
  .normalizedDifference(['B8', 'B12'])
  .rename('NBR_PRE');

// Calcular NBR despues del incendio.
var NBR_POST = imagenPOST
  .normalizedDifference(['B8', 'B12'])
  .rename('NBR_POST');

// Calcular dNBR.
var dNBR = NBR_PRE
  .subtract(NBR_POST)
  .rename('dNBR');

// Crear la mascara binaria bruta.
// 1 = candidato a quemado.
// 0 = no supera el umbral.
var bruta = dNBR
  .gte(UMBRAL)
  .unmask(0)
  .clip(aoi)
  .rename('m')
  .toByte();

// Mostrar el dNBR y la mascara inicial.
Map.addLayer(
  dNBR,
  {
    min: -0.3,
    max: 0.8,
    palette: ['2166ac', 'ffffff', 'fdae61', 'a50026']
  },
  '2. dNBR',
  false
);

Map.addLayer(
  bruta.selfMask(),
  {palette: ['ffff00']},
  '3. Mascara bruta',
  true
);

print('Umbral utilizado:', UMBRAL);


// ===== 3. FUNCION PARA CALCULAR SUPERFICIES ===========================

// Calcular las hectareas de los pixeles con valor 1.
function hectareas(mascara) {

  var area = ee.Image.pixelArea()
    .divide(10000)
    .rename('hectareas');

  var imagenArea = area
    .updateMask(mascara.eq(1));

  var resultado = imagenArea.reduceRegion({
    reducer: ee.Reducer.sum(),
    geometry: aoi,
    crs: proyeccionAnalisis,
    scale: ESCALA,
    maxPixels: 1e10
  });

  return ee.Number(resultado.get('hectareas', 0));
}

// Superficie inicial.
print('Superficie de mascara bruta (ha):', hectareas(bruta));


// ===== 4. FILTRO DE MODA 3x3 ==========================================

// Cada pixel toma el valor mas frecuente de su vecindad.
// Ayuda a eliminar pixeles aislados.
var moda = bruta.focalMode({
  radius: 1,
  kernelType: 'square',
  units: 'pixels'
})
.unmask(0)
.clip(aoi)
.rename('m')
.toByte();

Map.addLayer(
  moda.selfMask(),
  {palette: ['ff8c00']},
  '4. Filtro de moda 3x3',
  false
);

print('Superficie despues de moda (ha):', hectareas(moda));


// ===== 5. OPERACIONES MORFOLOGICAS (DEMOSTRACION) ====================

// Estas cuatro operaciones se aplican sobre la mascara bruta para
// comparar su efecto. La cadena final esta en la seccion 6.

// Erosion: elimina bordes y zonas estrechas.
var erosion = bruta.focalMin({
  radius: 1,
  kernelType: 'square',
  units: 'pixels'
})
.unmask(0)
.clip(aoi);

// Dilatacion: amplia las zonas afectadas.
var dilatacion = bruta.focalMax({
  radius: 1,
  kernelType: 'square',
  units: 'pixels'
})
.unmask(0)
.clip(aoi);

// Apertura: erosion seguida de dilatacion.
var apertura = erosion.focalMax({
  radius: 1,
  kernelType: 'square',
  units: 'pixels'
})
.unmask(0)
.clip(aoi);

// Cierre: dilatacion seguida de erosion.
var cierre = dilatacion.focalMin({
  radius: 1,
  kernelType: 'square',
  units: 'pixels'
})
.unmask(0)
.clip(aoi);

// Mostrar las operaciones en capas independientes.
Map.addLayer(
  erosion.selfMask(),
  {palette: ['800080']},
  '5a. Erosion',
  false
);

Map.addLayer(
  dilatacion.selfMask(),
  {palette: ['ff69b4']},
  '5b. Dilatacion',
  false
);

Map.addLayer(
  apertura.selfMask(),
  {palette: ['ff00ff']},
  '5c. Apertura',
  false
);

Map.addLayer(
  cierre.selfMask(),
  {palette: ['00ced1']},
  '5d. Cierre',
  false
);

// Comparar superficies de las operaciones.
print('Superficie erosion (ha):', hectareas(erosion));
print('Superficie dilatacion (ha):', hectareas(dilatacion));
print('Superficie apertura (ha):', hectareas(apertura));
print('Superficie cierre (ha):', hectareas(cierre));


// ===== 6. LIMPIEZA FINAL (MISMA CADENA QUE LOS SCRIPTS 06, 07 Y 08) ====

// Cadena: moda -> erosion -> dilatacion (apertura) ->
// dilatacion -> erosion (cierre) -> grupos pequenos.
var erosionM = moda.focalMin({
  radius: 1,
  kernelType: 'square',
  units: 'pixels'
});

var aperturaM = erosionM.focalMax({
  radius: 1,
  kernelType: 'square',
  units: 'pixels'
});

var cierreM = aperturaM
  .focalMax({
    radius: 1,
    kernelType: 'square',
    units: 'pixels'
  })
  .focalMin({
    radius: 1,
    kernelType: 'square',
    units: 'pixels'
  });

// Contar los pixeles conectados a cada zona quemada.
// Se consideran conexiones de ocho vecinos.
var tam = cierreM.selfMask().connectedPixelCount({
  maxSize: 100,
  eightConnected: true
});

// Mostrar el tamano de los grupos.
Map.addLayer(
  tam,
  {
    min: 1,
    max: 100,
    palette: ['ff0000', 'ffff00', '00ff00']
  },
  '6a. Tamano de grupos conectados',
  false
);

// Mantener grupos con al menos 25 pixeles.
// A 20 m por pixel, 25 pixeles equivalen aproximadamente a 1 ha.
var limpia = cierreM
  .updateMask(tam.gte(MIN_PIXELES))
  .unmask(0)
  .clip(aoi)
  .rename('m')
  .toByte();

Map.addLayer(
  limpia.selfMask(),
  {palette: ['ff0000']},
  '6b. Resultado sin grupos pequenos',
  false
);

print('Superficie sin grupos pequenos (ha):', hectareas(limpia));


// ===== 7. MASCARA DE AGUA PERMANENTE ================================

// Cargar la frecuencia de presencia de agua del JRC.
var aguaJRC = ee.Image('JRC/GSW1_4/GlobalSurfaceWater')
  .select('occurrence');

// Considerar agua permanente la presencia superior al 80 %.
var aguaPerm = aguaJRC
  .gt(80)
  .unmask(0)
  .clip(aoi);

// Mostrar el agua permanente.
Map.addLayer(
  aguaPerm.selfMask(),
  {palette: ['0000ff']},
  '7. Agua permanente JRC',
  false
);

// Cuantificar candidatos quemados sobre agua permanente.
var quemadoAgua = limpia.and(aguaPerm);

print(
  'Superficie candidata sobre agua permanente (ha):',
  hectareas(quemadoAgua)
);


// ===== 8. MASCARA DE COBERTURA DEL SUELO (NLCD 2016) =================

// NLCD 2016 (anterior al incendio) y mascara de cultivos.
var nlcd = ee.ImageCollection('USGS/NLCD_RELEASES/2016_REL')
  .filter(ee.Filter.eq('system:index', '2016'))
  .first()
  .select('landcover');

// Cultivos: 81 = pasto/heno, 82 = cultivos.
var cultivos = nlcd.eq(81).or(nlcd.eq(82)).unmask(0);

// Mostrar la cobertura.
Map.addLayer(
  nlcd.clip(aoi),
  {},
  '8a. NLCD 2016',
  false
);

// Vegetacion natural:
// 41-43 = bosque, 52 = matorral, 71 = pastizal.
var combustible = nlcd.eq(41).or(nlcd.eq(42)).or(nlcd.eq(43))
  .or(nlcd.eq(52))
  .or(nlcd.eq(71))
  .unmask(0)
  .clip(aoi);

// Clase urbana: 21-24.
var urbano = nlcd.gte(21).and(nlcd.lte(24))
  .unmask(0)
  .clip(aoi);

// Mostrar las coberturas por separado.
Map.addLayer(
  combustible.selfMask(),
  {palette: ['228b22']},
  '8b. Vegetacion natural NLCD',
  false
);

Map.addLayer(
  urbano.selfMask(),
  {palette: ['808080']},
  '8c. Zona urbana NLCD',
  false
);

// Identificar candidatos quemados sobre vegetacion.
var quemadoVegetacion = limpia.and(combustible);

// Identificar candidatos quemados sobre zona urbana.
var quemadoUrbano = limpia.and(urbano);

print(
  'Candidatos quemados sobre vegetacion (ha):',
  hectareas(quemadoVegetacion)
);

print(
  'Candidatos quemados sobre zona urbana (ha):',
  hectareas(quemadoUrbano)
);

// Mostrar posibles candidatos quemados fuera de las clases
// de vegetacion y zona urbana.
var otrasCoberturas = combustible
  .or(urbano)
  .not();

var quemadoOtrasCoberturas = limpia.and(otrasCoberturas);

Map.addLayer(
  quemadoOtrasCoberturas.selfMask(),
  {palette: ['000000']},
  '8d. Candidatos en otras coberturas',
  false
);


// ===== 9. RELIEVE: SOMBREADO Y PENDIENTE ==============================

// Cargar el modelo digital de elevaciones SRTM.
var mde = ee.Image('USGS/SRTMGL1_003');

// Calcular sombreado del relieve.
var sombreado = ee.Terrain.hillshade(mde).clip(aoi);

// Calcular pendiente en grados.
var pendiente = ee.Terrain.slope(mde).clip(aoi);

// Mostrar ambas capas como informacion auxiliar.
Map.addLayer(
  sombreado,
  {min: 0, max: 255},
  '9a. Sombreado del relieve',
  false
);

Map.addLayer(
  pendiente,
  {
    min: 0,
    max: 40,
    palette: ['ffffff', 'ffa500', 'ff0000']
  },
  '9b. Pendiente en grados',
  false
);


// ===== 10. RESULTADOS FINALES ========================================

// Resultado general:
// se eliminan grupos pequenos, agua permanente y cultivos.
// Se conservan las zonas urbanas para no perder la parte
// del incendio que afecto a Paradise.
// La condicion dNBR >= UMBRAL elimina los pixeles de borde que la
// morfologia anade por debajo del umbral (debe estar igual en 06, 07 y 08).
var resultadoFinal = limpia
  .and(aguaPerm.not())
  .and(cultivos.not())
  .and(dNBR.gte(UMBRAL))
  .rename('afectado')
  .toByte();

// Resultado restringido a vegetacion natural.
// Es una capa auxiliar, no sustituye al resultado general.
var resultadoVegetacion = resultadoFinal
  .and(combustible)
  .rename('afectado_vegetacion');

// Candidatos urbanos despues de la limpieza y las mascaras.
var resultadoUrbano = resultadoFinal
  .and(urbano)
  .rename('afectado_urbano');

// Mostrar el resultado general.
Map.addLayer(
  resultadoFinal.selfMask(),
  {palette: ['a50026']},
  '10. Resultado final - incluye urbano',
  true
);

// Mostrar por separado vegetacion y urbano.
Map.addLayer(
  resultadoVegetacion.selfMask(),
  {palette: ['228b22']},
  '10a. Resultado en vegetacion',
  false
);

Map.addLayer(
  resultadoUrbano.selfMask(),
  {palette: ['808080']},
  '10b. Resultado en urbano',
  false
);

// Calcular superficies finales.
print(
  'Superficie final - todas las coberturas (ha):',
  hectareas(resultadoFinal)
);

print(
  'Superficie final - vegetacion (ha):',
  hectareas(resultadoVegetacion)
);

print(
  'Superficie final - urbano (ha):',
  hectareas(resultadoUrbano)
);


// ===== 11. RESUMEN DE SUPERFICIES ====================================

// Crear una tabla con las superficies obtenidas en cada etapa.
var pasos = ee.FeatureCollection([

  ee.Feature(null, {
    paso: '1. Mascara bruta',
    hectareas: hectareas(bruta)
  }),

  ee.Feature(null, {
    paso: '2. Moda 3x3',
    hectareas: hectareas(moda)
  }),

  ee.Feature(null, {
    paso: '3. Sin grupos pequenos',
    hectareas: hectareas(limpia)
  }),

  ee.Feature(null, {
    paso: '4. Sin agua ni cultivos',
    hectareas: hectareas(resultadoFinal)
  })

]);

print('Resumen de superficies por etapa:', pasos);

// Crear el grafico de superficies.
var graficoPasos = ui.Chart.feature.byFeature({
  features: pasos,
  xProperty: 'paso',
  yProperties: ['hectareas']
})
.setChartType('ColumnChart')
.setOptions({
  title: 'Superficie detectada tras cada etapa de limpieza',
  hAxis: {
    title: 'Etapa de procesamiento',
    slantedText: true,
    slantedTextAngle: 30
  },
  vAxis: {
    title: 'Superficie (ha)'
  },
  legend: {
    position: 'none'
  }
});

print('Grafico de limpieza:', graficoPasos);


// ===== 12. CONTEXTO CARTOGRAFICO =====================================

Map.centerObject(perimetroCamp, 10);

Map.addLayer(
  perimetroCamp,
  {color: '00ffff'},
  'Perimetro oficial MTBS',
  true
);

Map.addLayer(
  ee.Image().paint(aoi, 0, 2),
  {palette: ['yellow']},
  'Limite AOI',
  false
);


// ===== 13. LEYENDA DEL MAPA ==========================================

// Crear el panel de la leyenda.
var leyenda = ui.Panel({
  style: {
    position: 'bottom-left',
    padding: '8px 15px',
    backgroundColor: 'white'
  }
});

// Titulo de la leyenda.
leyenda.add(ui.Label({
  value: 'Limpieza y máscaras - Camp Fire',
  style: {
    fontWeight: 'bold',
    fontSize: '14px',
    margin: '0 0 8px 0'
  }
}));

// Colores y nombres de las capas.
var elementosLeyenda = [
  ['ffff00', 'Máscara bruta (dNBR ≥ 0,10)'],
  ['ff8c00', 'Filtro de moda 3x3'],
  ['ff0000', 'Sin grupos pequeños'],
  ['800080', 'Erosión'],
  ['ff69b4', 'Dilatación'],
  ['ff00ff', 'Apertura'],
  ['00ced1', 'Cierre'],
  ['0000ff', 'Agua permanente'],
  ['228b22', 'Vegetación natural (NLCD 2016)'],
  ['808080', 'Zona urbana (NLCD 2016)'],
  ['000000', 'Otras coberturas'],
  ['a50026', 'Resultado final (incluye urbano)'],
  ['00ffff', 'Perímetro oficial MTBS']
];

// Crear una fila por cada elemento.
elementosLeyenda.forEach(function(elemento) {

  var color = elemento[0];
  var nombre = elemento[1];

  var fila = ui.Panel({
    widgets: [

      ui.Label({
        style: {
          backgroundColor: '#' + color,
          padding: '8px',
          margin: '0 8px 4px 0'
        }
      }),

      ui.Label({
        value: nombre,
        style: {
          margin: '0 0 4px 0',
          fontSize: '11px'
        }
      })

    ],
    layout: ui.Panel.Layout.Flow('horizontal')
  });

  leyenda.add(fila);
});

// Añadir la leyenda al mapa.
Map.add(leyenda);
