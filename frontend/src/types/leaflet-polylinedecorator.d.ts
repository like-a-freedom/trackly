// Type declaration for the side-effect Leaflet plugin.
declare module 'leaflet-polylinedecorator' {
    import type * as L from 'leaflet';

    interface PatternOptions {
        offset?: number | string;
        repeat?: number | string;
        symbol?: L.DecoratorSymbol;
    }

    interface PolylineDecoratorOptions {
        patterns: PatternOptions[];
    }

    class PolylineDecorator extends L.Layer {
        constructor(polyline: L.Polyline | L.LatLngExpression[], options?: PolylineDecoratorOptions);
        setPaths(polyline: L.Polyline | L.LatLngExpression[]): this;
        setPatterns(patterns: PatternOptions[]): this;
    }

    function polylineDecorator(polyline: L.Polyline | L.LatLngExpression[], options?: PolylineDecoratorOptions): PolylineDecorator;

    export { PolylineDecorator, polylineDecorator };
    export default PolylineDecorator;
}
