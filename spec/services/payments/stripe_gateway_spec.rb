# frozen_string_literal: true

require "spec_helper"

# What each gateway call sends to Stripe over the real stripe 1.58 HTTP stack (WebMock, no stripe-ruby-mock).
describe Payments::StripeGateway do
  subject(:gateway) { described_class.new }

  around do |example|
    api_key = Stripe.api_key
    Stripe.api_key = "sk_test_gateway"
    example.run
  ensure
    Stripe.api_key = api_key
  end

  # Stubs one Stripe endpoint to answer +body+ as JSON, only for requests with +query+ that +match+ accepts.
  def stub_stripe(method, path, body, query: nil, status: 200, &match)
    stub = stub_request(method, "https://api.stripe.com/v1/#{path}")
    stub = stub.with(query: query) if query
    stub = stub.with(&match) if match
    stub.to_return(status: status, body: body.to_json)
  end

  def form(request) = Rack::Utils.parse_nested_query(request.body)

  def key(request) = request.headers["Idempotency-Key"]

  def error(type, message) = { error: { type: type, message: message } }

  it "has the same public methods and parameters as FakeStripeGateway, the stand-in in service specs" do
    methods = described_class.public_instance_methods(false)

    expect(FakeStripeGateway.public_instance_methods(false)).to include(*methods)
    methods.each do |name|
      expect(FakeStripeGateway.instance_method(name).parameters)
        .to eq(described_class.instance_method(name).parameters), name.to_s
    end
  end

  describe "#create_charge" do
    it "posts the params, with the idempotency key as the Idempotency-Key header rather than a param" do
      params = { "customer" => "cus_1", "amount" => "5000", "currency" => "usd", "metadata" => { "team_id" => "7" } }
      stub = stub_stripe(:post, "charges", { id: "ch_1", object: "charge" }) do |request|
        key(request) == "charge-abc" && form(request) == params
      end

      charge = gateway.create_charge({ customer: "cus_1", amount: 5000, currency: "usd", metadata: { "team_id" => 7 } },
                                     idempotency_key: "charge-abc")

      expect(stub).to have_been_requested.once
      expect(charge).to be_a(Stripe::Charge)
      expect(charge.id).to eq("ch_1")
    end

    it "sends the account's pinned API version (config/initializers/stripe.rb) as the Stripe-Version header" do
      stub = stub_stripe(:post, "charges", { id: "ch_1", object: "charge" }) do |request|
        request.headers["Stripe-Version"] == "2015-01-26"
      end

      gateway.create_charge({ customer: "cus_1", amount: 5000, currency: "usd" }, idempotency_key: "charge-v")

      expect(stub).to have_been_requested.once
    end

    it "lets a declined card through as Stripe::CardError" do
      stub_stripe(:post, "charges", error("card_error", "Your card was declined."), status: 402)

      expect { gateway.create_charge({ amount: 5000 }, idempotency_key: "charge-x") }
        .to raise_error(Stripe::CardError, "Your card was declined.")
    end
  end

  describe "#retrieve_charge" do
    it "asks Stripe to expand the charge's refunds, which API versions from 2022-11-15 leave out by default" do
      refunds = { object: "list", data: [{ id: "re_1", object: "refund", amount: 5000, created: 1_700_000_000 }] }
      charge = { id: "ch_1", object: "charge", refunded: true, refunds: refunds }
      stub = stub_stripe(:get, "charges/ch_1", charge, query: { "expand" => ["refunds"] })

      retrieved = gateway.retrieve_charge("ch_1")

      expect(stub).to have_been_requested.once
      expect(retrieved.id).to eq("ch_1")
      expect(retrieved.refunds.data.map(&:id)).to eq(["re_1"])
    end

    it "lets an unknown charge through as Stripe::InvalidRequestError" do
      body = error("invalid_request_error", "No such charge: ch_nope")
      stub_stripe(:get, "charges/ch_nope", body, query: hash_including({}), status: 404)

      expect { gateway.retrieve_charge("ch_nope") }
        .to raise_error(Stripe::InvalidRequestError, /No such charge: ch_nope/)
    end
  end

  describe "#charges_since" do
    it "lists the customer's charges since the time, 100 a page, fetching the next page only as it is read" do
      query = { "customer" => "cus_1", "created" => { "gte" => "1700000000" }, "limit" => "100" }
      page = ->(id, more) { { object: "list", url: "/v1/charges", has_more: more, data: [{ id: id }] } }
      first = stub_stripe(:get, "charges", page.call("ch_2", true), query: query)
      second = stub_stripe(:get, "charges", page.call("ch_1", false), query: query.merge("starting_after" => "ch_2"))

      charges = gateway.charges_since(customer: "cus_1", created_gte: 1_700_000_000)

      expect(charges.first.id).to eq("ch_2")
      expect(second).not_to have_been_requested
      expect(charges.map(&:id)).to eq(%w[ch_2 ch_1])
      expect(first).to have_been_requested.once
      expect(second).to have_been_requested.once
    end
  end

  describe "#create_refund" do
    it "posts only the charge, with the idempotency key as the Idempotency-Key header" do
      stub = stub_stripe(:post, "refunds", { id: "re_1", object: "refund", charge: "ch_1" }) do |request|
        key(request) == "refund-ch_1" && form(request) == { "charge" => "ch_1" }
      end

      refund = gateway.create_refund(charge: "ch_1", idempotency_key: "refund-ch_1")

      expect(stub).to have_been_requested.once
      expect(refund).to be_a(Stripe::Refund)
      expect(refund.id).to eq("re_1")
    end
  end

  describe "customers" do
    it "creates a customer with the card token as its source" do
      params = { "source" => "tok_visa", "email" => "a@example.com", "metadata" => { "user_id" => "3" } }
      stub = stub_stripe(:post, "customers", { id: "cus_1", object: "customer" }) { |request| form(request) == params }

      customer = gateway.create_customer(source: "tok_visa", email: "a@example.com", metadata: { user_id: 3 })

      expect(stub).to have_been_requested.once
      expect(customer.id).to eq("cus_1")
    end

    it "retrieves a customer" do
      stub_stripe(:get, "customers/cus_1", { id: "cus_1", object: "customer", email: "a@example.com" })

      expect(gateway.retrieve_customer("cus_1").email).to eq("a@example.com")
    end

    it "sets the customer's default card through source (not the older card param) and its email" do
      stub_stripe(:get, "customers/cus_1", { id: "cus_1", object: "customer", email: "old@example.com" })
      saved_customer = { id: "cus_1", object: "customer", email: "new@example.com", default_source: "card_new" }
      update = stub_stripe(:post, "customers/cus_1", saved_customer) do |request|
        form(request) == { "source" => "tok_new", "email" => "new@example.com" }
      end

      saved = gateway.update_customer(gateway.retrieve_customer("cus_1"), source: "tok_new", email: "new@example.com")

      expect(update).to have_been_requested.once
      expect(saved.default_source).to eq("card_new")
      expect(saved.email).to eq("new@example.com")
    end
  end
end
