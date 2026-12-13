
/************************************************************
 * APAIT - GRUPO O
 * CAMP FIRE (CALIFORNIA, 2018)
 * ARCHIVO: 08_resultados_mapa_exportacion.js
 *
 * OBJETIVO:
 * Mapa final, leyenda, panel de resultados y exportaciones.
 *
 * SENSOR: Sentinel-2 L1C
 * PRE:  7 octubre 2018
 * POST: 31 diciembre 2018
 *
 * La máscara reproduce el procesamiento validado
 * en los scripts 06 y 07.
 ************************************************************/


// ===== 0. ZONA DE ESTUDIO Y PARÁMETROS =======================

// Colección de perímetros oficiales MTBS.
var mtbs = ee.FeatureCollection(
  'USFS/GTAC/MTBS/burned_area_boundaries/v1'
);

// Punto de referencia de Paradise.
var paradise = ee.Geometry.Point([-121.6219, 39.7596]);

// Localizar el Camp Fire.
var campFire = mtbs
  .filter(ee.Filter.eq('Incid_Name', 'CAMP'))
  .filterBounds(paradise.buffer(50000));
  
  print('Número de incendios encontrados:', campFire.size());

var incendio = ee.Feature(campFire.first());

// Geometría del perímetro oficial.
var perimetroCamp = incendio.geometry();

// Área de estudio: perímetro más 10 km.
var aoi = perimetroCamp.buffer(10000);

// Fechas de análisis.
var PRE = ['2018-10-07', '2018-10-08'];
var POST = ['2018-12-31', '2019-01-01'];

// Parámetros de análisis.
var ESCALA = 20;
var MIN_PIXELES = 25;

var UMBRAL = 0.10;   // USGS; ver script 03 (Otsu descartado

// Umbrales de severidad USGS.
var UMBRAL_BAJA = 0.10;
var UMBRAL_MODERADA_BAJA = 0.27;
var UMBRAL_MODERADA_ALTA = 0.44;
var UMBRAL_ALTA = 0.66;

// Paleta de severidad.
var PALETA_SEV = [
  'ffffff',
  'fee08b',
  'fdae61',
  'f46d43',
  'a50026'
];

// Nombres de las clases.
// La clase 0 son píxeles de la máscara final
// cuyo dNBR no alcanza el umbral de severidad baja.
var NOMBRES_SEV = [
  'Residual (<0,10)',
  'Baja',
  'Moderada-baja',
  'Moderada-alta',
  'Alta'
];

// Centrar el mapa.
Map.centerObject(perimetroCamp, 10);


// ===== 1. PROCESAMIENTO SENTINEL-2 ===========================

// Colección Sentinel-2 L1C armonizada.
var S2 = ee.ImageCollection('COPERNICUS/S2_HARMONIZED');

// Seleccionar imágenes PRE.
var coleccionPRE = S2
  .filterBounds(aoi)
  .filterDate(PRE[0], PRE[1]);

// Seleccionar imágenes POST.
var coleccionPOST = S2
  .filterBounds(aoi)
  .filterDate(POST[0], POST[1]);

print('1. Número de imágenes PRE:', coleccionPRE.size());
print('1. Número de imágenes POST:', coleccionPOST.size());


// ===== 1.1. MÁSCARA DE NUBES QA60 ============================

function mascaraQA60(imagen) {

  var qa = imagen.select('QA60');

  // Bit 10: nubes opacas.
  var nubes = qa.bitwiseAnd(1 << 10).eq(0);

  // Bit 11: cirros.
  var cirros = qa.bitwiseAnd(1 << 11).eq(0);

  return imagen.updateMask(nubes.and(cirros));
}

coleccionPRE = coleccionPRE.map(mascaraQA60);
coleccionPOST = coleccionPOST.map(mascaraQA60);


// ===== 1.2. PROYECCIÓN Y MOSAICOS =============================

// Utilizar la proyección de la banda B12 de PRE.
var proyeccionAnalisis = ee.Image(coleccionPRE.first())
  .select('B12')
  .projection();

print('1. Proyección del análisis:', proyeccionAnalisis);

// Mosaico PRE.
var imagenPRE = coleccionPRE
  .mosaic()
  .setDefaultProjection(proyeccionAnalisis)
  .clip(aoi);

// Mosaico POST.
var imagenPOST = coleccionPOST
  .mosaic()
  .setDefaultProjection(proyeccionAnalisis)
  .clip(aoi);


// ===== 1.3. CÁLCULO NBR Y dNBR ================================

// B8 = infrarrojo cercano (NIR).
// B12 = infrarrojo de onda corta 2 (SWIR2).

var NBR_PRE = imagenPRE.normalizedDifference(['B8', 'B12']);

var NBR_POST = imagenPOST.normalizedDifference(['B8', 'B12']);

// dNBR = NBR PRE - NBR POST.
var dNBR = NBR_PRE
  .subtract(NBR_POST)
  .rename('dNBR')
  .setDefaultProjection(proyeccionAnalisis);


// ===== 1.4. MÁSCARA INICIAL CON UMBRAL OTSU ===================

var mascaraBruta = dNBR
  .gte(UMBRAL)
  .unmask(0)
  .clip(aoi);


// ===== 1.5. LIMPIEZA MORFOLÓGICA ==============================

// Filtro de moda 3x3.
var moda = mascaraBruta.focalMode({
  radius: 1,
  kernelType: 'square',
  units: 'pixels'
});

// Erosión.
var erosion = moda.focalMin({
  radius: 1,
  kernelType: 'square',
  units: 'pixels'
});

// Dilatación.
var dilatacion = moda.focalMax({
  radius: 1,
  kernelType: 'square',
  units: 'pixels'
});

// Apertura.
var apertura = erosion.focalMax({
  radius: 1,
  kernelType: 'square',
  units: 'pixels'
});

// Cierre.
// Se reproduce exactamente la operación del script 06.
var cierre = apertura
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


// ===== 1.6. ELIMINACIÓN DE GRUPOS PEQUEÑOS ====================

var tamGrupos = cierre.selfMask().connectedPixelCount({
  maxSize: 100,
  eightConnected: true
});

var limpia = cierre
  .updateMask(tamGrupos.gte(MIN_PIXELES))
  .unmask(0);


// ===== 1.7. MÁSCARA DE AGUA PERMANENTE ========================

var aguaJRC = ee.Image('JRC/GSW1_4/GlobalSurfaceWater');

var aguaPermanente = aguaJRC
  .select('occurrence')
  .gt(80)
  .unmask(0)
  .clip(aoi)
  .setDefaultProjection(proyeccionAnalisis);

// NLCD 2016 (anterior al incendio) y máscara de cultivos
var nlcd = ee.ImageCollection('USGS/NLCD_RELEASES/2016_REL')
  .filter(ee.Filter.eq('system:index', '2016'))
  .first()
  .select('landcover');

var cultivos = nlcd.eq(81).or(nlcd.eq(82)).unmask(0);

// ===== 1.8. MÁSCARA FINAL DE ZONA AFECTADA ====================

// Se conservan las zonas urbanas (no hay máscara de combustible).
// Se excluyen agua permanente y cultivos.
// dNBR >= UMBRAL elimina los píxeles de borde que añade la
// morfología por debajo del umbral (igual que en los scripts 05, 06 y 07).
var mascaraFinal = limpia
  .and(aguaPermanente.not())
  .and(cultivos.not())
  .and(dNBR.gte(UMBRAL))
  .rename('afectado')
  .clip(aoi)
  .setDefaultProjection(proyeccionAnalisis)
  .toByte();


// ===== 1.9. CLASIFICACIÓN DE SEVERIDAD ========================

var severidad = dNBR.multiply(0)
  .where(dNBR.gte(UMBRAL_BAJA), 1)
  .where(dNBR.gte(UMBRAL_MODERADA_BAJA), 2)
  .where(dNBR.gte(UMBRAL_MODERADA_ALTA), 3)
  .where(dNBR.gte(UMBRAL_ALTA), 4)
  .rename('severidad')
  .toByte();

// Aplicar la máscara final.
// Los píxeles no afectados quedan enmascarados.
var severidadLimpia = severidad
  .updateMask(mascaraFinal)
  .clip(aoi);


// ===== 1.10. COMPROBACIÓN DE SUPERFICIE =======================

var AREA_HA = ee.Image.pixelArea()
  .divide(10000)
  .rename('ha')
  .setDefaultProjection(proyeccionAnalisis);

var superficieFinal = AREA_HA
  .updateMask(mascaraFinal)
  .reduceRegion({
    reducer: ee.Reducer.sum(),
    geometry: aoi,
    crs: proyeccionAnalisis,
    scale: ESCALA,
    maxPixels: 1e13,
    tileScale: 4
  });

print(
  '1. Superficie afectada en AOI (ha):',
  superficieFinal.get('ha')
);

print('1. Umbral utilizado:', UMBRAL);


// ===== 2. MAPA FINAL PARA PRESENTACIÓN ========================

// Eliminar las capas auxiliares.
Map.layers().reset();

// Fondo satélite.
Map.setOptions('SATELLITE');

// Centrar en el perímetro del incendio.
Map.centerObject(perimetroCamp, 10);

// Imagen POST en composición SWIR.
Map.addLayer(
  imagenPOST,
  {
    bands: ['B12', 'B8', 'B4'],
    min: 0,
    max: 4000
  },
  '2a. Composite POST (SWIR)',
  false
);

// Mapa de severidad.
Map.addLayer(
  severidadLimpia,
  {
    min: 0,
    max: 4,
    palette: PALETA_SEV
  },
  '2b. Severidad del incendio',
  true
);



// ===== 3. PERÍMETRO VECTORIAL ================================

// Convertir la máscara afectada a polígonos.
var perimetro = mascaraFinal
  .selfMask()
  .toInt()
  .reduceToVectors({
    geometry: aoi,
    crs: proyeccionAnalisis,
    scale: ESCALA,
    geometryType: 'polygon',
    eightConnected: true,
    labelProperty: 'afectado',
    maxPixels: 1e13,
    tileScale: 4
  });

print('3. Número de polígonos:', perimetro.size());

// Perímetro obtenido por nuestro método.
// Se muestra solo el contorno negro, sin relleno.
Map.addLayer(
  perimetro.style({
    color: '000000',
    fillColor: '00000000',
    width: 1
  }),
  {},
  '3a. Perímetro propio'
);

// Perímetro oficial MTBS.
// Se convierte la geometría a FeatureCollection
// y se dibuja únicamente el contorno azul.
var perimetroMTBSVisual = ee.FeatureCollection([
  ee.Feature(perimetroCamp)
]).style({
  color: '0000ff',
  fillColor: '00000000',
  width: 2
});

Map.addLayer(
  perimetroMTBSVisual,
  {},
  '3b. Perímetro oficial MTBS'
);

// ===== 4. LEYENDA =============================================

var leyenda = ui.Panel({
  style: {
    position: 'bottom-left',
    padding: '8px 12px'
  }
});

leyenda.add(ui.Label(
  'Severidad (dNBR, USGS)',
  {
    fontWeight: 'bold',
    margin: '0 0 6px 0'
  }
));

// Crear una fila por clase de severidad.
NOMBRES_SEV.forEach(function(nombre, i) {

  leyenda.add(ui.Panel([
    ui.Label('', {
      backgroundColor: '#' + PALETA_SEV[i],
      padding: '8px',
      margin: '0 6px 4px 0'
    }),

    ui.Label(nombre, {
      margin: '0 0 4px 0'
    })

  ], ui.Panel.Layout.flow('horizontal')));

});

// Perímetro propio.
leyenda.add(ui.Panel([
  ui.Label('', {
    border: '2px solid black',
    padding: '6px',
    margin: '0 6px 4px 0'
  }),

  ui.Label('Perímetro propio', {
    margin: '0 0 4px 0'
  })

], ui.Panel.Layout.flow('horizontal')));

// Perímetro MTBS.
leyenda.add(ui.Panel([
  ui.Label('', {
    border: '2px solid blue',
    padding: '6px',
    margin: '0 6px 4px 0'
  }),

  ui.Label('Perímetro oficial MTBS', {
    margin: '0 0 4px 0'
  })

], ui.Panel.Layout.flow('horizontal')));

Map.add(leyenda);


// ===== 5. PANEL LATERAL DE RESULTADOS ========================

// Panel lateral.
var panel = ui.Panel({
  style: {
    width: '340px',
    padding: '10px'
  }
});

// Título.
panel.add(ui.Label(
  'Camp Fire, California',
  {
    fontSize: '19px',
    fontWeight: 'bold'
  }
));

panel.add(ui.Label(
  'Incendio de noviembre de 2018'
));

// Sensor y fechas.
panel.add(ui.Label(
  'Sentinel-2 L1C · PRE: ' + PRE[0] +
  ' · POST: ' + POST[0],
  {
    fontSize: '12px'
  }
));

// Descripción del método.
panel.add(ui.Label(
  'Método: dNBR, con umbral 0,10 (USGS), limpieza morfológica, eliminación de grupos pequeños y exclusión de agua permanente.',
  {
    fontSize: '12px',
    color: '555555'
  }
));


// ===== 5.1. SUPERFICIE TOTAL ================================

var etiquetaArea = ui.Label(
  'Calculando superficie...',
  {
    fontSize: '16px',
    color: 'a50026',
    fontWeight: 'bold'
  }
);

panel.add(etiquetaArea);

// Calcular superficie detectada.
var haTotal = ee.Number(
  superficieFinal.get('ha')
);

// Mostrar el resultado.
haTotal.evaluate(function(valor, error) {

  etiquetaArea.setValue(
    error
      ? 'Error: ' + error
      : 'Superficie detectada: ' +
        Math.round(valor).toLocaleString('es-ES') +
        ' ha'
  );

});


// ===== 5.2. SUPERFICIE DEL PERÍMETRO MTBS ====================

var etiquetaMTBS = ui.Label(
  'Calculando perímetro MTBS...',
  {
    fontSize: '13px'
  }
);

panel.add(etiquetaMTBS);

// Área geométrica del perímetro oficial.
var haMTBS = perimetroCamp
  .area(1)
  .divide(10000);

haMTBS.evaluate(function(valor, error) {

  etiquetaMTBS.setValue(
    error
      ? 'Error: ' + error
      : 'Superficie geométrica MTBS: ' +
        Math.round(valor).toLocaleString('es-ES') +
        ' ha'
  );

});

panel.add(ui.Label(
  'La superficie detectada por Sentinel-2 no equivale necesariamente al área geométrica del perímetro MTBS.',
  {
    fontSize: '11px',
    color: '666666'
  }
));


// ===== 5.3. SUPERFICIE DETECTADA DENTRO Y FUERA DE MTBS ======

// Crear una máscara raster del perímetro oficial.
var mascaraMTBS = ee.Image(0)
  .byte()
  .paint(campFire, 1)
  .rename('mtbs')
  .clip(aoi)
  .setDefaultProjection(proyeccionAnalisis);

// Superficie detectada dentro del perímetro MTBS.
var areaDentroMTBS = AREA_HA
  .updateMask(mascaraFinal.and(mascaraMTBS.eq(1)))
  .reduceRegion({
    reducer: ee.Reducer.sum(),
    geometry: aoi,
    crs: proyeccionAnalisis,
    scale: ESCALA,
    maxPixels: 1e13,
    tileScale: 4
  }).get('ha');

// Superficie detectada fuera del perímetro MTBS.
var areaFueraMTBS = AREA_HA
  .updateMask(mascaraFinal.and(mascaraMTBS.eq(0)))
  .reduceRegion({
    reducer: ee.Reducer.sum(),
    geometry: aoi,
    crs: proyeccionAnalisis,
    scale: ESCALA,
    maxPixels: 1e13,
    tileScale: 4
  }).get('ha');

var etiquetaDentro = ui.Label('Calculando superficie dentro de MTBS...');

var etiquetaFuera = ui.Label('Calculando superficie fuera de MTBS...');

panel.add(etiquetaDentro);
panel.add(etiquetaFuera);

ee.Number(areaDentroMTBS).evaluate(function(valor, error) {

  etiquetaDentro.setValue(
    error
      ? 'Error al calcular superficie interior'
      : 'Detectada dentro de MTBS: ' +
        Math.round(valor).toLocaleString('es-ES') +
        ' ha'
  );

});

ee.Number(areaFueraMTBS).evaluate(function(valor, error) {

  etiquetaFuera.setValue(
    error
      ? 'Error al calcular superficie exterior'
      : 'Detectada fuera de MTBS: ' +
        Math.round(valor).toLocaleString('es-ES') +
        ' ha'
  );

});


// ===== 5.4. HECTÁREAS POR CLASE DE SEVERIDAD ================

// Sumar hectáreas agrupadas por clase.
var grupos = ee.List(
  AREA_HA
  .addBands(severidadLimpia)
    .reduceRegion({
      reducer: ee.Reducer.sum().group({
        groupField: 1,
        groupName: 'clase'
      }),
      geometry: aoi,
      crs: proyeccionAnalisis,
      scale: ESCALA,
      maxPixels: 1e13,
      tileScale: 4
    })
    .get('groups')
);

// Convertir los resultados en una FeatureCollection.
var haSev = ee.FeatureCollection(
  grupos.map(function(g) {

    g = ee.Dictionary(g);

    var clase = ee.Number(g.get('clase'));
    var hectareas = ee.Number(g.get('sum'));

    return ee.Feature(null, {
      clase: clase,
      nombre: ee.List(NOMBRES_SEV).get(clase),
      ha: hectareas,
      porcentaje: hectareas.divide(haTotal).multiply(100)
    });

  })
).sort('clase');

// Gráfico de hectáreas por severidad.
var graficoSeveridad = ui.Chart.feature.byFeature({
  features: haSev,
  xProperty: 'nombre',
  yProperties: ['ha']
})
.setChartType('ColumnChart')
.setOptions({
  title: 'Superficie por severidad',
  legend: {
    position: 'none'
  },
  colors: ['f46d43'],
  vAxis: {
    title: 'Superficie (ha)'
  },
  hAxis: {
    title: 'Clase de severidad',
    slantedText: true,
    slantedTextAngle: 25
  }
});

panel.add(graficoSeveridad);


// ===== 5.5. COMPROBACIÓN DE SUPERFICIES ======================

print('5. Superficie total detectada (ha):', haTotal);

print('5. Hectáreas por severidad:', haSev);

print(
  '5. Suma de superficies por severidad (ha):',
  haSev.aggregate_sum('ha')
);

print(
  '5. Diferencia entre superficie total y suma de clases (ha):',
  haTotal.subtract(haSev.aggregate_sum('ha'))
);

print('5. Superficie geométrica MTBS (ha):', haMTBS);

print('5. Superficie detectada dentro MTBS (ha):', areaDentroMTBS);

print('5. Superficie detectada fuera MTBS (ha):', areaFueraMTBS);


// Pie del panel.
panel.add(ui.Label(
  'APAIT · Grupo O · Grado en Ingeniería Informática',
  {
    fontSize: '11px',
    color: '888888',
    margin: '12px 0 0 0'
  }
));

// Insertar panel en la interfaz.
ui.root.insert(0, panel);


// ===== 6. EXPORTACIONES ======================================

// Sistema de referencia WGS84 / UTM zona 10N.
// Adecuado para el área del Camp Fire.
var CRS = 'EPSG:32610';


// 6a. Ráster de severidad (GeoTIFF).
Export.image.toDrive({
  image: severidadLimpia,
  description: 'severidad_campfire',
  folder: 'APAIT',
  region: aoi,
  scale: ESCALA,
  crs: CRS,
  maxPixels: 1e13
});


// 6b. dNBR continuo (GeoTIFF).
Export.image.toDrive({
  image: dNBR.toFloat(),
  description: 'dNBR_campfire',
  folder: 'APAIT',
  region: aoi,
  scale: ESCALA,
  crs: CRS,
  maxPixels: 1e13
});


// 6c. Máscara final de zona afectada (GeoTIFF).
Export.image.toDrive({
  image: mascaraFinal,
  description: 'mascara_afectada_campfire',
  folder: 'APAIT',
  region: aoi,
  scale: ESCALA,
  crs: CRS,
  maxPixels: 1e13
});


// 6d. Perímetro propio (Shapefile).
Export.table.toDrive({
  collection: perimetro,
  description: 'perimetro_campfire',
  folder: 'APAIT',
  fileFormat: 'SHP'
});


// 6e. Tabla de hectáreas por severidad (CSV).
Export.table.toDrive({
  collection: haSev,
  description: 'ha_severidad_campfire',
  folder: 'APAIT',
  fileFormat: 'CSV',
  selectors: [
    'clase',
    'nombre',
    'ha',
    'porcentaje'
  ]
});


// 6f. Composite POST en color SWIR (GeoTIFF RGB).
Export.image.toDrive({
  image: imagenPOST.visualize({
    bands: ['B12', 'B8', 'B4'],
    min: 0,
    max: 4000
  }),
  description: 'composite_post_rgb_campfire',
  folder: 'APAIT',
  region: aoi,
  scale: ESCALA,
  crs: CRS,
  maxPixels: 1e13
});


// Mensaje final.
print(
  '6. Exportaciones preparadas. Abre Tasks y pulsa Run en las que quieras exportar.'
);

