
// LOTUS online tips (added 5 Dec 2026): the website makes the Ziina payment with the key saved in
// Settings > Gift vouchers, so the key never has to be copied. The website asks LOTUS which tip it is.
add_action( 'rest_api_init', function () {
	register_rest_route( 'empress-lotus/v1', '/tip', array(
		'methods' => 'POST', 'permission_callback' => '__return_true', 'callback' => 'empress_lotus_tip_bridge',
	) );
} );
function empress_lotus_tip_bridge( WP_REST_Request $req ) {
	$tip = preg_replace( '/[^a-f0-9-]/', '', strtolower( (string) $req->get_param( 'tip' ) ) );
	if ( 36 !== strlen( $tip ) || ! function_exists( 'empress_gv_ziina' ) ) return new WP_REST_Response( array( 'error' => 'Not available' ), 400 );
	$base = 'https://lotus.empress-balinese-massage.com/api/website/tip';
	$h    = array( 'Content-Type' => 'application/json', 'X-Lotus-Key' => EMPRESS_LOTUS_GV_KEY );
	$r    = wp_remote_get( $base . '?id=' . $tip, array( 'timeout' => 10, 'headers' => $h ) );
	if ( is_wp_error( $r ) || 200 !== (int) wp_remote_retrieve_response_code( $r ) ) return new WP_REST_Response( array( 'error' => 'Tip not found' ), 404 );
	$t = json_decode( wp_remote_retrieve_body( $r ), true );
	if ( 'pending' !== $t['status'] ) return array( 'ok' => 'paid' === $t['status'], 'status' => $t['status'] );
	$send = function ( $data ) use ( $base, $h ) {
		$r = wp_remote_post( $base, array( 'timeout' => 15, 'headers' => $h, 'body' => wp_json_encode( $data ) ) );
		return is_wp_error( $r ) ? array( 'ok' => false, 'status' => 'LOTUS not reachable' ) : json_decode( wp_remote_retrieve_body( $r ), true );
	};
	if ( empty( $t['pi_id'] ) ) {
		$s    = empress_gv_settings();
		$args = array(
			'amount' => (int) $t['amount'], 'currency_code' => 'AED', 'message' => (string) $t['message'],
			'success_url' => $t['success_url'], 'cancel_url' => $t['cancel_url'], 'failure_url' => $t['failure_url'],
		);
		if ( ! empty( $s['test'] ) ) $args['test'] = true;
		$pi = empress_gv_ziina( 'POST', '/payment_intent', $args );
		if ( is_wp_error( $pi ) ) return new WP_REST_Response( array( 'error' => $pi->get_error_message() ), 502 );
		$send( array( 'id' => $tip, 'pi_id' => $pi['id'] ) );
		return array( 'redirect_url' => $pi['redirect_url'] );
	}
	$pi = empress_gv_ziina( 'GET', '/payment_intent/' . rawurlencode( $t['pi_id'] ) );
	if ( is_wp_error( $pi ) ) return new WP_REST_Response( array( 'error' => $pi->get_error_message() ), 502 );
	return $send( array( 'id' => $tip, 'pi' => array( 'id' => $pi['id'], 'status' => $pi['status'], 'amount' => $pi['amount'], 'currency_code' => $pi['currency_code'] ) ) );
}
