/*******************************************************************************
 * APAIT · Grupo O · Camp Fire (California, 2018)
 * SCRIPT 06: SUPERFICIES POR SEVERIDAD Y COBERTURA
 *
 * Sensor: Sentinel-2 L1C
 * PRE:  07/10/2018
 * POST: 31/12/2018
 * Escala de análisis: 20 m
 * Umbral de quemado: dNBR >= 0,10 (USGS; Otsu descartado en el script 03)
 * Cobertura: NLCD 2016 (anterior al incendio)
 *
 * Calcula hectáreas por severidad y cobertura del suelo.
 * Conserva tanto vegetación como zonas urbanas.
 ******************************************************************************/

// ============================================================================
// 0. ZONA DE ESTUDIO Y PARÁMETROS
// ============================================================================

var paradise = ee.Geometry.Point([-121.6219, 39.7596]);

var mtbs = ee.FeatureCollection(
  'USFS/GTAC/MTBS/burned_area_boundaries/v1'
);

var incendio = mtbs
  .filter(ee.Filter.eq('Incid_Name', 'CAMP'))
  .filterBounds(paradise.buffer(50000));

var perimetroMTBS = incendio.geometry();
var aoi = perimetroMTBS.buffer(10000);

var FECHA_PRE = '2018-10-07';
var FECHA_POST = '2018-12-31';

var ESCALA = 20;
var MIN_PIXELES = 25;

var UMBRAL = 0.10;   // USGS; ver script 03 (Otsu descartado)

// Proyección de análisis: UTM zona 10N.
var PROYECCION = 'EPSG:32610';

Map.centerObject(aoi, 10);

Map.addLayer(
  ee.Image().paint(aoi, 0, 2),
  {palette: ['00FFFF']},
  'AOI - 10 km',
  false
);

Map.addLayer(
  ee.Image().paint(perimetroMTBS, 0, 2),
  {palette: ['FF00FF']},
  'Perímetro MTBS'
);

print('Incendio localizado:', incendio);
print('Fecha PRE:', FECHA_PRE);
print('Fecha POST:', FECHA_POST);
print('Umbral utilizado:', UMBRAL);


// ============================================================================
// 1. SENTINEL-2 L1C: PREPROCESADO
// ============================================================================

var coleccionS2 = ee.ImageCollection('COPERNICUS/S2_HARMONIZED');

function mascaraNubes(img) {
  var qa = img.select('QA60');

  var nubeOpaca = 1 << 10;
  var cirros = 1 << 11;

  var mascara = qa.bitwiseAnd(nubeOpaca).eq(0)
    .and(qa.bitwiseAnd(cirros).eq(0));

  return img.updateMask(mascara);
}

function obtenerImagen(fecha) {
  var inicio = ee.Date(fecha);
  var fin = inicio.advance(1, 'day');

  return coleccionS2
    .filterBounds(aoi)
    .filterDate(inicio, fin)
    .map(mascaraNubes)
    .mosaic()
    .clip(aoi);
}

var imagenPRE = obtenerImagen(FECHA_PRE);
var imagenPOST = obtenerImagen(FECHA_POST);

// Proyección nativa de B12 de una imagen PRE, antes del mosaico.
var coleccionPRE = coleccionS2
  .filterBounds(aoi)
  .filterDate('2018-10-07', '2018-10-08');

var proyeccionAnalisis = ee.Image(
  coleccionPRE.first()
).select('B12').projection();

print('Proyección de análisis:', proyeccionAnalisis);

imagenPRE = imagenPRE.setDefaultProjection(proyeccionAnalisis);
imagenPOST = imagenPOST.setDefaultProjection(proyeccionAnalisis);


// ============================================================================
// 2. CÁLCULO NBR Y dNBR
// ============================================================================

// Sentinel-2: B8 = NIR, B12 = SWIR2.

var nbrPRE = imagenPRE
  .normalizedDifference(['B8', 'B12'])
  .rename('NBR_PRE');

var nbrPOST = imagenPOST
  .normalizedDifference(['B8', 'B12'])
  .rename('NBR_POST');

var dNBR = nbrPRE
  .subtract(nbrPOST)
  .rename('dNBR')
  .setDefaultProjection(proyeccionAnalisis)
  .clip(aoi);

Map.addLayer(
  dNBR,
  {
    min: -0.2,
    max: 0.8,
    palette: ['1a9850', 'ffffbf', 'fdae61', 'd73027', '7b3294']
  },
  'dNBR',
  false
);


// ============================================================================
// 3. MÁSCARA DE SUPERFICIE QUEMADA Y LIMPIEZA
// ============================================================================

// Detección inicial con el umbral USGS (0,10).

var mascaraBruta = dNBR
  .gte(UMBRAL)
  .unmask(0)
  .clip(aoi);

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

// Apertura: erosión seguida de dilatación.
var apertura = erosion.focalMax({
  radius: 1,
  kernelType: 'square',
  units: 'pixels'
});

// Apertura seguida de cierre (dilatación + erosión).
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

// Eliminar grupos de menos de 25 píxeles.
var tamGrupos = cierre.selfMask()
  .connectedPixelCount({
    maxSize: 100,
    eightConnected: true
  });

var limpia = cierre
  .updateMask(tamGrupos.gte(MIN_PIXELES))
  .unmask(0);

// Máscara de agua permanente.
var aguaPermanente = ee.Image('JRC/GSW1_4/GlobalSurfaceWater')
  .select('occurrence')
  .gt(80)
  .unmask(0)
  .clip(aoi);

// NLCD 2016 (anterior al incendio) y máscara de cultivos.
var nlcd = ee.ImageCollection('USGS/NLCD_RELEASES/2016_REL')
  .filter(ee.Filter.eq('system:index', '2016'))
  .first()
  .select('landcover');

var cultivos = nlcd.eq(81).or(nlcd.eq(82)).unmask(0);

// IMPORTANTE:
// No aplicamos máscara de combustible, para conservar las zonas
// urbanas quemadas. Sí excluimos agua permanente y cultivos.
var afectado = limpia
  .and(aguaPermanente.not())
  .and(cultivos.not())
  .and(dNBR.gte(UMBRAL))
  .rename('afectado')
  .clip(aoi)
  .setDefaultProjection(proyeccionAnalisis);

Map.addLayer(
  afectado.selfMask(),
  {palette: ['A50026']},
  'Superficie quemada limpia'
);


// ============================================================================
// 4. CLASIFICACIÓN DE SEVERIDAD
// ============================================================================

// Umbrales de severidad USGS.
// 0 = píxel de la máscara con dNBR < 0,10 (borde morfológico).

var severidad = dNBR.multiply(0)
  .where(dNBR.gte(0.10), 1)
  .where(dNBR.gte(0.27), 2)
  .where(dNBR.gte(0.44), 3)
  .where(dNBR.gte(0.66), 4)
  .rename('severidad')
  .toByte()
  .updateMask(afectado)
  .clip(aoi)
  .setDefaultProjection(proyeccionAnalisis);

var PALETA_SEVERIDAD = [
  'fee08b',
  'fdae61',
  'f46d43',
  'a50026'
];

Map.addLayer(
  severidad,
  {
    min: 1,
    max: 4,
    palette: PALETA_SEVERIDAD
  },
  'Severidad del incendio'
);


// ============================================================================
// 5. COBERTURA DEL SUELO: NLCD 2016 (ANTERIOR AL INCENDIO)
// ============================================================================

var nombresCobertura = {
  '11': 'Agua', '21': 'Urbano (abierto)', '22': 'Urbano (baja)',
  '23': 'Urbano (media)', '24': 'Urbano (alta)', '31': 'Suelo desnudo',
  '41': 'Bosque caducifolio', '42': 'Bosque perenne', '43': 'Bosque mixto',
  '52': 'Matorral', '71': 'Pastizal', '90': 'Humedal leñoso',
  '95': 'Humedal herbáceo'
};

// Cobertura NLCD únicamente dentro de la superficie quemada.
var coberturaAfectada = nlcd
  .updateMask(afectado)
  .rename('cobertura')
  .setDefaultProjection(proyeccionAnalisis);

// Agrupación para el objetivo: 1 = bosque, 2 = urbano, 3 = otras.
var grupoCob = ee.Image(3)
  .where(nlcd.gte(41).and(nlcd.lte(43)), 1)
  .where(nlcd.gte(21).and(nlcd.lte(24)), 2)
  .rename('cobertura')
  .toByte()
  .updateMask(afectado)
  .setDefaultProjection(proyeccionAnalisis);

Map.addLayer(
  grupoCob,
  {
    min: 1,
    max: 3,
    palette: ['228b22', '808080', 'f0e68c']
  },
  'Bosque / urbano / otras (NLCD 2016)',
  false
);


// ============================================================================
// 6. FUNCIÓN PARA CALCULAR HECTÁREAS POR CLASE
// ============================================================================

// Área real de cada píxel, expresada en hectáreas.
var AREA_HA = ee.Image.pixelArea()
  .divide(10000)
  .rename('ha')
  .setDefaultProjection(proyeccionAnalisis);

function areaPorClase(imagenClases, banda, nombres, geometria, ambito) {

  var grupos = AREA_HA
    .addBands(imagenClases.select(banda).rename('clase'))
    .reduceRegion({
      reducer: ee.Reducer.sum().group({
        groupField: 1,
        groupName: 'clase'
      }),
      geometry: geometria,
      crs: PROYECCION,
      scale: ESCALA,
      maxPixels: 1e13,
      tileScale: 4
    })
    .get('groups');

  var listaGrupos = ee.List(
    ee.Algorithms.If(grupos, grupos, ee.List([]))
  );

  return ee.FeatureCollection(listaGrupos.map(function(g) {

    g = ee.Dictionary(g);

    var clase = ee.Number(g.get('clase')).int();
    var clave = clase.format('%d');

    var nombre = ee.Dictionary(nombres).get(clave, clave);

    var hectareas = ee.Number(g.get('sum'))
      .multiply(100)
      .round()
      .divide(100);

    return ee.Feature(null, {
      ambito: ambito,
      clase: clase,
      nombre: nombre,
      ha: hectareas
    });

  }));
}


// ============================================================================
// 7. SUPERFICIE TOTAL AFECTADA
// ============================================================================

var afectadoParaArea = afectado
  .selfMask()
  .rename('clase')
  .toByte();

function superficieTotal(geometria, ambito) {

  var tablaTotal = areaPorClase(
    afectadoParaArea,
    'clase',
    {'1': 'Superficie quemada'},
    geometria,
    ambito
  );

  print(
    'Superficie quemada - ' + ambito + ' (ha):',
    tablaTotal.aggregate_sum('ha')
  );
}

superficieTotal(aoi, 'AOI completo');
superficieTotal(perimetroMTBS, 'Perímetro MTBS');


// ============================================================================
// 8. HECTÁREAS POR SEVERIDAD
// ============================================================================

var nombresSeveridad = {
  '0': 'Residual (<0,10)',
  '1': 'Baja',
  '2': 'Moderada-baja',
  '3': 'Moderada-alta',
  '4': 'Alta'
};

var severidadAOI = areaPorClase(
  severidad, 'severidad', nombresSeveridad, aoi, 'AOI'
);

var severidadMTBS = areaPorClase(
  severidad, 'severidad', nombresSeveridad,
  perimetroMTBS, 'MTBS'
);

print('HECTÁREAS POR SEVERIDAD - AOI:', severidadAOI);
print('HECTÁREAS POR SEVERIDAD - MTBS:', severidadMTBS);

print(
  ui.Chart.feature.byFeature({
    features: severidadAOI,
    xProperty: 'nombre',
    yProperties: ['ha']
  })
  .setChartType('ColumnChart')
  .setOptions({
    title: 'Superficie por severidad - AOI',
    legend: {position: 'none'},
    vAxis: {title: 'Hectáreas'}
  })
);

print(
  ui.Chart.feature.byFeature({
    features: severidadMTBS,
    xProperty: 'nombre',
    yProperties: ['ha']
  })
  .setChartType('ColumnChart')
  .setOptions({
    title: 'Superficie por severidad - MTBS',
    legend: {position: 'none'},
    vAxis: {title: 'Hectáreas'}
  })
);


// ============================================================================
// 9. HECTÁREAS POR COBERTURA DEL SUELO
// ============================================================================

var coberturaAOI = areaPorClase(
  coberturaAfectada,
  'cobertura',
  nombresCobertura,
  aoi,
  'AOI'
);

var coberturaMTBS = areaPorClase(
  coberturaAfectada,
  'cobertura',
  nombresCobertura,
  perimetroMTBS,
  'MTBS'
);

print('HECTÁREAS POR COBERTURA - AOI:', coberturaAOI);
print('HECTÁREAS POR COBERTURA - MTBS:', coberturaMTBS);

print(
  ui.Chart.feature.byFeature({
    features: coberturaAOI,
    xProperty: 'nombre',
    yProperties: ['ha']
  })
  .setChartType('PieChart')
  .setOptions({
    title: 'Superficie quemada por cobertura (NLCD 2016) - AOI'
  })
);

print(
  ui.Chart.feature.byFeature({
    features: coberturaMTBS,
    xProperty: 'nombre',
    yProperties: ['ha']
  })
  .setChartType('PieChart')
  .setOptions({
    title: 'Superficie quemada por cobertura (NLCD 2016) - MTBS'
  })
);

// Cifra que responde al objetivo: bosque frente a urbano.
var nombresGrupo = {'1': 'Bosque', '2': 'Urbano', '3': 'Otras'};

var grupoAOI = areaPorClase(
  grupoCob, 'cobertura', nombresGrupo, aoi, 'AOI'
);

var grupoMTBS = areaPorClase(
  grupoCob, 'cobertura', nombresGrupo, perimetroMTBS, 'MTBS'
);

print('BOSQUE / URBANO - AOI:', grupoAOI);
print('BOSQUE / URBANO - MTBS:', grupoMTBS);


// ============================================================================
// 10. EXPORTAR TABLAS CSV A GOOGLE DRIVE
// ============================================================================

Export.table.toDrive({
  collection: severidadAOI,
  description: 'CampFire_severidad_AOI',
  folder: 'APAIT',
  fileFormat: 'CSV',
  selectors: ['ambito', 'nombre', 'ha']
});

Export.table.toDrive({
  collection: severidadMTBS,
  description: 'CampFire_severidad_MTBS',
  folder: 'APAIT',
  fileFormat: 'CSV',
  selectors: ['ambito', 'nombre', 'ha']
});

Export.table.toDrive({
  collection: coberturaAOI,
  description: 'CampFire_cobertura_AOI',
  folder: 'APAIT',
  fileFormat: 'CSV',
  selectors: ['ambito', 'nombre', 'ha']
});

Export.table.toDrive({
  collection: coberturaMTBS,
  description: 'CampFire_cobertura_MTBS',
  folder: 'APAIT',
  fileFormat: 'CSV',
  selectors: ['ambito', 'nombre', 'ha']
});

Export.table.toDrive({
  collection: grupoMTBS,
  description: 'CampFire_bosque_urbano_MTBS',
  folder: 'APAIT',
  fileFormat: 'CSV',
  selectors: ['ambito', 'nombre', 'ha']
});


// ============================================================================
// 11. LEYENDA DEL MAPA
// ============================================================================

var leyenda = ui.Panel({
  style: {
    position: 'bottom-left',
    padding: '8px 12px',
    width: '250px'
  }
});

leyenda.add(ui.Label({
  value: 'LEYENDA',
  style: {
    fontWeight: 'bold',
    fontSize: '14px',
    margin: '0 0 8px 0'
  }
}));

function agregarLeyenda(color, nombre) {

  var muestra = ui.Label({
    style: {
      backgroundColor: color,
      padding: '8px',
      margin: '0 8px 4px 0',
      border: '1px solid #555555'
    }
  });

  var etiqueta = ui.Label({
    value: nombre,
    style: {
      margin: '0 0 4px 0',
      fontSize: '11px'
    }
  });

  leyenda.add(ui.Panel({
    widgets: [muestra, etiqueta],
    layout: ui.Panel.Layout.Flow('horizontal')
  }));
}

// Severidad (dNBR, USGS)
leyenda.add(ui.Label('SEVERIDAD (dNBR, USGS)', {
  fontWeight: 'bold',
  margin: '6px 0 4px 0'
}));

agregarLeyenda('#fee08b', 'Baja (0,10-0,27)');
agregarLeyenda('#fdae61', 'Moderada-baja (0,27-0,44)');
agregarLeyenda('#f46d43', 'Moderada-alta (0,44-0,66)');
agregarLeyenda('#a50026', 'Alta (>0,66)');

// Cobertura agrupada (capa desactivada por defecto)
leyenda.add(ui.Label('COBERTURA NLCD 2016 (capa opcional)', {
  fontWeight: 'bold',
  margin: '8px 0 4px 0'
}));

agregarLeyenda('#228b22', 'Bosque (41-43)');
agregarLeyenda('#808080', 'Urbano (21-24)');
agregarLeyenda('#f0e68c', 'Otras');

// Perímetro
leyenda.add(ui.Label('REFERENCIA', {
  fontWeight: 'bold',
  margin: '8px 0 4px 0'
}));

agregarLeyenda('#FF00FF', 'Perímetro MTBS');

Map.add(leyenda);
