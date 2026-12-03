var margin = {top: 20, right: 20, bottom: 30, left: 40},
    width = 660 - margin.left - margin.right,
    height = 220 - margin.top - margin.bottom;

//var parseDate = d3.time.format("%a %b %d").parse;

var x = d3.time.scale()
    .range([0, width]);

var y = d3.scale.linear()
    .range([height, 0]);

var xAxis = d3.svg.axis()
    .scale(x)
    .orient("bottom");

var date_f = d3.format("s");

var yAxis = d3.svg.axis()
    .scale(y)
    .orient("left")
    .tickSize(-width)
    .tickFormat(date_f);


var area = d3.svg.area()
    .x(function(d) { return x(d.date); })
    .y0(height)
    .y1(function(d) { return y(d.count); });

// var svg = d3.select("body").append("#graph")
//var svg = d3.select("#graph")
var svg = d3.select("#graph").append("svg")
    .attr("width", width + margin.left + margin.right)
    .attr("height", height + margin.top + margin.bottom)
  .append("g")
    .attr("transform", "translate(" + margin.left + "," + margin.top + ")");

var tooltip = svg.append("text")
              .attr('x', 0)
              .attr('y', -6);

// live target 300ms load time!
// d3.json("http://freedns.afraid.org/stats/?action=json", function(error, data) {

d3.json("stats.json", function(error, data) {
  var new_data = [];
  var query_by_date = {};
  var ymd_fmt = d3.time.format("%Y-%m-%d");
  var max_queries = 600000000;
  data.forEach(function(d) {
    d.count = +d.count;

    if (d.count < max_queries) {
      var time = +d.date * 1000;
      d.date = new Date(time);
      query_by_date[ymd_fmt(d.date)] = d.count;
      new_data.push(d);
    }
  });

  data = new_data;
  x.domain(d3.extent(data, function(d) { return d.date; }));
  y.domain(d3.extent([0, d3.max(data, function(d) { return d.count; })]));
  //y.domain(d3.extent(data, function(d) { return d.count; }));

  svg.append("g")
      .attr("class", "x axis")
      .attr("transform", "translate(0," + height + ")")
      .call(xAxis);

  svg.append("g")
      .attr("class", "y axis")
      .call(yAxis)
    .append("text")
      .attr("transform", "rotate(-90)")
      .attr("y", 6)
      .attr("x", -10)
      .attr("dy", ".91em")
      .style("text-anchor", "end")
      .text("queries");

  svg.append("path")
      .datum(data)
      .attr("class", "area")
      .attr("d", area)
      .on("mousemove", function() {
        var coord = d3.mouse(this);
        var d = x.invert(coord[0]);
        var c = query_by_date[ymd_fmt(d)];
		var prefix = d3.formatPrefix(c);
		//tooltip.text(ymd_fmt(d) + ' ' + Math.round(prefix.scale(c)) +''+ prefix.symbol);
		tooltip.text(ymd_fmt(d) + ' : ' + prefix.scale(c).toFixed(1) +' '+ prefix.symbol + 'illion Queries');
        //tooltip.text(ymd_fmt(d) + ' ' + date_f(d3.round(c,2)));
      });
});
