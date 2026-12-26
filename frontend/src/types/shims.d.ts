// Type declarations for modules without types

// Extend Leaflet types for markerCluster and other plugins
import 'leaflet';

declare module 'leaflet' {
    interface LayerGroup<P = any> {
        addTo(map: Map): this;
        removeFrom(map: Map): this;
    }

    interface DecoratorDirectionPoint { latLng: LatLng; heading: number; }
    interface DecoratorSymbol {
        buildSymbol(point: DecoratorDirectionPoint, latLngs: LatLng[], map: Map, index: number, total: number): Layer;
    }
    interface DecoratorPattern { offset?: number | string; repeat?: number | string; symbol: DecoratorSymbol; }
    function polylineDecorator(polyline: Polyline | LatLngExpression[], options: { patterns: DecoratorPattern[] }): Layer;

    namespace Symbol {
        interface ArrowHeadOptions {
            pixelSize?: number;
            headAngle?: number;
            polygon?: boolean;
            pathOptions?: PathOptions;
        }
        function arrowHead(options?: ArrowHeadOptions): DecoratorSymbol;
    }
}
